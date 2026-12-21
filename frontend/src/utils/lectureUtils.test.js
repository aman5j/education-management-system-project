import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { test } from "node:test";

import {
  LECTURE_PERMISSIONS,
  buildCreateLecturePayload,
  buildUpdateLecturePayload,
  canArchiveLecture,
  canCreateLecture,
  canDeleteLecture,
  canEditLecture,
  canPublishLecture,
  canUnpublishLecture,
  canViewLecture,
  formatBatchAudience,
  formatBytes,
  formatDuration,
  getLectureBasePath,
  validateLectureForm,
} from "./lectureUtils.js";
import { evaluateStaffRouteAccess } from "../components/auth/staffRoutePermissions.js";

const __dirname = path.dirname(fileURLToPath(import.meta.url));

const adminUser = { _id: "admin-1", role: "admin" };
const studentUser = { _id: "stu-1", role: "student" };
const makeStaff = (id, permissions = [], isActive = true) => ({
  _id: id,
  role: "staff",
  assignedRole: { isActive, permissions },
});

const draftLectureOwn = {
  id: "lec-1",
  status: "Draft",
  createdBy: { id: "staff-1", name: "Teacher 1" },
};
const publishedLectureOwn = {
  id: "lec-2",
  status: "Published",
  createdBy: { id: "staff-1", name: "Teacher 1" },
};
const archivedLectureOwn = {
  id: "lec-3",
  status: "Archived",
  createdBy: { id: "staff-1", name: "Teacher 1" },
};

test("lectureService uses shared api instance and exposes all Phase 4 endpoints without instituteId", () => {
  const source = fs.readFileSync(
    path.resolve(__dirname, "../services/lectureService.js"),
    "utf8"
  );

  assert.match(source, /import api from "\.\/api"/);
  assert.doesNotMatch(source, /axios\.create/);
  assert.doesNotMatch(source, /instituteId/);
  assert.match(source, /const LECTURES_API = "\/lectures"/);
  assert.match(source, /\/publish/);
  assert.match(source, /\/unpublish/);
  assert.match(source, /\/archive/);
  assert.match(source, /api\.get/);
  assert.match(source, /api\.post/);
  assert.match(source, /api\.put/);
  assert.match(source, /api\.patch/);
  assert.match(source, /api\.delete/);
});

test("validateLectureForm enforces required title, course, driveFileId, and numeric bounds", () => {
  const emptyErrors = validateLectureForm({});
  assert.ok(emptyErrors.title);
  assert.ok(emptyErrors.course_id);
  assert.ok(emptyErrors.driveFileId);

  const shortTitle = validateLectureForm({
    title: "A",
    course_id: "c1",
    driveFileId: "d1",
    displayOrder: -1,
    durationSeconds: -5,
  });
  assert.ok(shortTitle.title);
  assert.ok(shortTitle.displayOrder);
  assert.ok(shortTitle.durationSeconds);

  const validDraft = validateLectureForm({
    title: "React Hooks Deep Dive",
    course_id: "c1",
    driveFileId: "d1",
    displayOrder: 2,
    durationSeconds: 1800,
  });
  assert.deepEqual(validDraft, {});

  // Published metadata edits do not require re-entering locked course/driveFileId
  const validPublished = validateLectureForm(
    { title: "Updated Title" },
    { isPublished: true }
  );
  assert.deepEqual(validPublished, {});
});

test("payload builders omit server-managed fields and enforce Published core-field lock", () => {
  const createPayload = buildCreateLecturePayload({
    title: "  Chapter 1  ",
    description: "  Intro  ",
    course_id: "course-1",
    subject_id: "",
    batch_ids: ["b1", "b1", "b2"],
    chapterTitle: "  Module 1 ",
    displayOrder: "3",
    durationSeconds: "900",
    driveFileId: "drive-1",
    driveSourceType: "library",
    // Malicious/client-supplied restricted fields must be stripped
    instituteId: "evil",
    driveFolderId: "evil",
    videoMeta: { mimeType: "video/mp4" },
    mimeType: "video/mp4",
    sizeBytes: 123,
    status: "Published",
  });

  assert.equal(createPayload.title, "Chapter 1");
  assert.equal(createPayload.subject_id, null);
  assert.deepEqual(createPayload.batch_ids, ["b1", "b2"]);
  assert.equal(createPayload.displayOrder, 3);
  assert.equal(createPayload.durationSeconds, 900);
  assert.equal(createPayload.instituteId, undefined);
  assert.equal(createPayload.driveFolderId, undefined);
  assert.equal(createPayload.videoMeta, undefined);
  assert.equal(createPayload.mimeType, undefined);
  assert.equal(createPayload.sizeBytes, undefined);
  assert.equal(createPayload.status, undefined);

  // Published update sends ONLY metadata fields
  const pubUpdate = buildUpdateLecturePayload(
    {
      title: "New Title",
      description: "New Desc",
      chapterTitle: "Ch 2",
      displayOrder: 5,
      durationSeconds: 1200,
      course_id: "other-course",
      subject_id: "other-subject",
      batch_ids: ["b9"],
      driveFileId: "other-video",
    },
    publishedLectureOwn
  );

  assert.deepEqual(Object.keys(pubUpdate).sort(), [
    "chapterTitle",
    "description",
    "displayOrder",
    "durationSeconds",
    "title",
  ]);

  // Draft update includes academic and video reference fields
  const draftUpdate = buildUpdateLecturePayload(
    {
      title: "Draft Title",
      course_id: "c2",
      subject_id: "s2",
      batch_ids: ["b2"],
      driveFileId: "drive-2",
      driveSourceType: "library",
    },
    draftLectureOwn
  );
  assert.equal(draftUpdate.course_id, "c2");
  assert.equal(draftUpdate.driveFileId, "drive-2");
});

test("permission matrix enforces admin, staff manage_own, staff manage, lifecycle rules, and denies students", () => {
  // Admin full access honoring lifecycle rules
  assert.equal(canCreateLecture(adminUser), true);
  assert.equal(canViewLecture(draftLectureOwn, adminUser), true);
  assert.equal(canEditLecture(draftLectureOwn, adminUser), true);
  assert.equal(canEditLecture(publishedLectureOwn, adminUser), true);
  assert.equal(canEditLecture(archivedLectureOwn, adminUser), false);
  assert.equal(canPublishLecture(draftLectureOwn, adminUser), true);
  assert.equal(canPublishLecture(publishedLectureOwn, adminUser), false);
  assert.equal(canUnpublishLecture(publishedLectureOwn, adminUser), true);
  assert.equal(canUnpublishLecture(draftLectureOwn, adminUser), false);
  assert.equal(canArchiveLecture(publishedLectureOwn, adminUser), true);
  assert.equal(canArchiveLecture(archivedLectureOwn, adminUser), false);
  assert.equal(canDeleteLecture(draftLectureOwn, adminUser), true);
  assert.equal(canDeleteLecture(publishedLectureOwn, adminUser), false);
  assert.equal(canDeleteLecture(archivedLectureOwn, adminUser), false);

  // Staff with no permissions denied
  const noPerm = makeStaff("staff-1", []);
  assert.equal(canCreateLecture(noPerm), false);
  assert.equal(canViewLecture(draftLectureOwn, noPerm), false);
  assert.equal(canEditLecture(draftLectureOwn, noPerm), false);

  // Staff with inactive role denied even with permissions
  const inactive = makeStaff("staff-1", [LECTURE_PERMISSIONS.MANAGE], false);
  assert.equal(canCreateLecture(inactive), false);
  assert.equal(canViewLecture(draftLectureOwn, inactive), false);

  // Staff manage_own: own allowed, others denied
  const ownStaff = makeStaff("staff-1", [LECTURE_PERMISSIONS.MANAGE_OWN]);
  const otherOwnStaff = makeStaff("staff-2", [LECTURE_PERMISSIONS.MANAGE_OWN]);
  assert.equal(canCreateLecture(ownStaff), false);
  assert.equal(canViewLecture(draftLectureOwn, ownStaff), true);
  assert.equal(canEditLecture(draftLectureOwn, ownStaff), true);
  assert.equal(canPublishLecture(draftLectureOwn, ownStaff), true);
  assert.equal(canDeleteLecture(draftLectureOwn, ownStaff), true);

  assert.equal(canViewLecture(draftLectureOwn, otherOwnStaff), false);
  assert.equal(canEditLecture(draftLectureOwn, otherOwnStaff), false);
  assert.equal(canPublishLecture(draftLectureOwn, otherOwnStaff), false);
  assert.equal(canDeleteLecture(draftLectureOwn, otherOwnStaff), false);

  // Staff manage: institute-wide allowed
  const manageAll = makeStaff("staff-2", [LECTURE_PERMISSIONS.MANAGE]);
  assert.equal(canCreateLecture(manageAll), true);
  assert.equal(canEditLecture(draftLectureOwn, manageAll), true);
  assert.equal(canDeleteLecture(draftLectureOwn, manageAll), true);

  // Student denied everywhere
  assert.equal(canCreateLecture(studentUser), false);
  assert.equal(canViewLecture(publishedLectureOwn, studentUser), false);
  assert.equal(canEditLecture(draftLectureOwn, studentUser), false);
  assert.equal(canPublishLecture(draftLectureOwn, studentUser), false);
  assert.equal(canDeleteLecture(draftLectureOwn, studentUser), false);
});

test("staff route guard rules enforce explicit lecture permissions", () => {
  const noPerm = makeStaff("s1", []);
  const viewOnly = makeStaff("s1", [LECTURE_PERMISSIONS.VIEW]);
  const createStaff = makeStaff("s1", [LECTURE_PERMISSIONS.CREATE]);
  const ownStaff = makeStaff("s1", [LECTURE_PERMISSIONS.MANAGE_OWN]);

  assert.equal(evaluateStaffRouteAccess(noPerm, "/staff/lectures").allowed, false);
  assert.equal(evaluateStaffRouteAccess(viewOnly, "/staff/lectures").allowed, true);
  assert.equal(evaluateStaffRouteAccess(viewOnly, "/staff/lectures/add").allowed, false);
  assert.equal(evaluateStaffRouteAccess(viewOnly, "/staff/lectures/abc/edit").allowed, false);
  assert.equal(evaluateStaffRouteAccess(createStaff, "/staff/lectures/add").allowed, true);
  assert.equal(evaluateStaffRouteAccess(ownStaff, "/staff/lectures/abc/edit").allowed, true);
  assert.equal(evaluateStaffRouteAccess(studentUser, "/staff/lectures").allowed, false);
});

test("formatters and base path helpers work accurately", () => {
  assert.equal(getLectureBasePath("/admin/lectures"), "/admin/lectures");
  assert.equal(getLectureBasePath("/staff/lectures/123"), "/staff/lectures");
  assert.equal(formatBytes(0), "0 B");
  assert.equal(formatBytes(2048), "2.0 KB");
  assert.equal(formatBytes(5 * 1024 * 1024), "5.0 MB");
  assert.equal(formatBytes(null), "—");
  assert.equal(formatDuration(90), "1m 30s");
  assert.equal(formatDuration(3665), "1h 01m 05s");
  assert.equal(formatDuration(null), "—");
  assert.equal(formatBatchAudience([]), "All Batches");
  assert.equal(
    formatBatchAudience([{ name: "Morning" }, { name: "Evening" }]),
    "Morning, Evening"
  );
});
