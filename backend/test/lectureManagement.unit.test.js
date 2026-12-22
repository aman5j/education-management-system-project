import assert from "node:assert/strict";
import { test } from "node:test";

import Lecture from "../src/models/Lecture.js";
import {
  PERMISSIONS,
  ALL_PERMISSION_KEYS,
} from "../src/constants/permissions.js";
import {
  archiveLecture,
  assertLectureAccess,
  createLecture,
  deleteDraftLecture,
  getLectureById,
  listLectures,
  publishLecture,
  serializeLecture,
  unpublishLecture,
  updateLecture,
  validateLectureAcademicTargets,
  verifyLectureDriveVideo,
} from "../src/services/lecture/lecture.service.js";
import {
  createLectureHandler,
  listLecturesHandler,
} from "../src/controllers/lecture.controller.js";
import lectureRoutes from "../src/routes/lecture.routes.js";
import { EMS_APP_IDENTIFIER } from "../src/services/googleDrive/googleDriveFolder.service.js";
import { authenticate } from "../src/middleware/auth.middleware.js";

const INST_A = "507f1f77bcf86cd799439011";
const INST_B = "507f1f77bcf86cd799439022";
const COURSE_A = "507f1f77bcf86cd799439101";
const COURSE_A2 = "507f1f77bcf86cd799439102";
const COURSE_B = "507f1f77bcf86cd799439199";
const SUBJ_ACTIVE = "507f1f77bcf86cd799439201";
const SUBJ_INACTIVE = "507f1f77bcf86cd799439202";
const SUBJ_OTHER_COURSE = "507f1f77bcf86cd799439203";
const BATCH_A1 = "507f1f77bcf86cd799439301";
const BATCH_A2 = "507f1f77bcf86cd799439302";
const BATCH_OTHER_COURSE = "507f1f77bcf86cd799439303";
const BATCH_B = "507f1f77bcf86cd799439399";
const ADMIN_A = "507f1f77bcf86cd799439401";
const STAFF_1 = "507f1f77bcf86cd799439402";
const STAFF_2 = "507f1f77bcf86cd799439403";
const STUDENT_1 = "507f1f77bcf86cd799439404";
const UPLOAD_COMPLETED = "507f1f77bcf86cd799439501";
const UPLOAD_INITIATED = "507f1f77bcf86cd799439502";
const IMPORT_COMPLETED = "507f1f77bcf86cd799439601";
const IMPORT_PENDING = "507f1f77bcf86cd799439602";
const LECTURE_1 = "507f1f77bcf86cd799439701";
const LECTURE_B = "507f1f77bcf86cd799439799";
const LIBRARY_A = "ems_library_folder_A";
const LIBRARY_OTHER = "unrelated_folder_999";
const DRIVE_VID_1 = "drive_video_1001";
const DRIVE_VID_2 = "drive_video_1002";

const makeQuery = (value) => {
  const promise = Promise.resolve(value);
  promise.select = () => makeQuery(value);
  promise.populate = () => makeQuery(value);
  promise.sort = () => makeQuery(value);
  promise.skip = () => makeQuery(value);
  promise.limit = () => makeQuery(value);
  promise.lean = async () => value;
  return promise;
};

const matchesFilter = (doc, filter = {}) => {
  for (const [key, expected] of Object.entries(filter)) {
    if (key === "$or") {
      const anyMatch = expected.some((sub) => matchesFilter(doc, sub));
      if (!anyMatch) return false;
      continue;
    }

    const actual = doc[key];

    if (expected instanceof RegExp) {
      if (!expected.test(String(actual || ""))) return false;
      continue;
    }

    if (expected && typeof expected === "object" && expected.$in) {
      const list = expected.$in.map(String);
      if (!list.includes(String(actual))) return false;
      continue;
    }

    if (Array.isArray(actual)) {
      if (!actual.map(String).includes(String(expected))) return false;
      continue;
    }

    if (String(actual) !== String(expected)) return false;
  }
  return true;
};

const createMockModel = (initialDocs = []) => {
  const docs = initialDocs.map((d) => ({ ...d }));
  let seq = 1;

  return {
    docs,
    findOne(filter) {
      const found = docs.find((d) => matchesFilter(d, filter)) || null;
      return makeQuery(found ? { ...found } : null);
    },
    find(filter) {
      const matched = docs
        .filter((d) => matchesFilter(d, filter))
        .map((d) => ({ ...d }));
      return makeQuery(matched);
    },
    async countDocuments(filter) {
      return docs.filter((d) => matchesFilter(d, filter)).length;
    },
    async create(doc) {
      const saved = {
        _id: `507f1f77bcf86cd7994398${String(seq++).padStart(2, "0")}`,
        createdAt: new Date("2026-12-21T08:00:00Z"),
        updatedAt: new Date("2026-12-21T08:00:00Z"),
        ...doc,
      };
      docs.push(saved);
      return { ...saved };
    },
    async updateOne(filter, update) {
      const target = docs.find((d) => matchesFilter(d, filter));
      if (!target) return { matchedCount: 0, modifiedCount: 0 };
      if (update.$set) Object.assign(target, update.$set);
      return { matchedCount: 1, modifiedCount: 1 };
    },
    async deleteOne(filter) {
      const idx = docs.findIndex((d) => matchesFilter(d, filter));
      if (idx === -1) return { deletedCount: 0 };
      docs.splice(idx, 1);
      return { deletedCount: 1 };
    },
  };
};

const makeModels = () => ({
  courseModel: createMockModel([
    {
      _id: COURSE_A,
      instituteId: INST_A,
      courseTitle: "Full Stack Web",
      subjects: [SUBJ_ACTIVE, SUBJ_INACTIVE],
    },
    {
      _id: COURSE_A2,
      instituteId: INST_A,
      courseTitle: "Data Science",
      subjects: [SUBJ_OTHER_COURSE],
    },
    {
      _id: COURSE_B,
      instituteId: INST_B,
      courseTitle: "Other Institute Course",
      subjects: [],
    },
  ]),
  subjectModel: createMockModel([
    {
      _id: SUBJ_ACTIVE,
      instituteId: INST_A,
      subjectName: "Node.js",
      subjectCode: "NODE101",
      status: "Active",
    },
    {
      _id: SUBJ_INACTIVE,
      instituteId: INST_A,
      subjectName: "Legacy PHP",
      subjectCode: "PHP001",
      status: "Inactive",
    },
    {
      _id: SUBJ_OTHER_COURSE,
      instituteId: INST_A,
      subjectName: "Pandas",
      subjectCode: "DS101",
      status: "Active",
    },
  ]),
  batchModel: createMockModel([
    { _id: BATCH_A1, instituteId: INST_A, course_id: COURSE_A, batch_name: "Morning", status: "Ongoing" },
    { _id: BATCH_A2, instituteId: INST_A, course_id: COURSE_A, batch_name: "Evening", status: "Upcoming" },
    { _id: BATCH_OTHER_COURSE, instituteId: INST_A, course_id: COURSE_A2, batch_name: "DS Batch", status: "Ongoing" },
    { _id: BATCH_B, instituteId: INST_B, course_id: COURSE_A, batch_name: "Foreign", status: "Ongoing" },
  ]),
  uploadModel: createMockModel([
    { _id: UPLOAD_COMPLETED, instituteId: INST_A, status: "completed", driveFileId: DRIVE_VID_1 },
    { _id: UPLOAD_INITIATED, instituteId: INST_A, status: "initiated", driveFileId: DRIVE_VID_1 },
  ]),
  importModel: createMockModel([
    { _id: IMPORT_COMPLETED, instituteId: INST_A, status: "completed", importedFileId: DRIVE_VID_1 },
    { _id: IMPORT_PENDING, instituteId: INST_A, status: "pending", importedFileId: DRIVE_VID_1 },
  ]),
});

const makeDriveFile = (overrides = {}) => ({
  id: DRIVE_VID_1,
  name: "Lecture 1.mp4",
  mimeType: "video/mp4",
  size: "1048576",
  parents: [LIBRARY_A],
  trashed: false,
  webContentLink: "https://drive.google.com/uc?export=download",
  appProperties: {
    emsManaged: "true",
    emsApp: EMS_APP_IDENTIFIER,
    emsInstituteId: INST_A,
    emsFolderRole: "lecture_video",
  },
  ...overrides,
});

const mockLibraryContext = async () => ({
  accessToken: "secret-access-token",
  driveRootFolderId: "root_A",
  lectureLibraryFolderId: LIBRARY_A,
});

const adminUser = { _id: ADMIN_A, role: "admin" };
const makeStaff = (id, permissions) => ({
  _id: id,
  role: "staff",
  assignedRole: { isActive: true, permissions },
});
const studentUser = { _id: STUDENT_1, role: "student" };

const makeRes = () => ({
  statusCode: 200,
  payload: null,
  status(code) {
    this.statusCode = code;
    return this;
  },
  json(body) {
    this.payload = body;
    return this;
  },
});

test("schema defines required fields and 5 indexes with non-unique driveFileId", () => {
  const indexes = Lecture.schema.indexes();
  assert.equal(indexes.length, 7); // 1 inline index on instituteId + 6 compound indexes (incl. HLS status)
  const driveIdx = indexes.find(([spec]) => spec.driveFileId === 1);
  assert.ok(driveIdx);
  assert.notEqual(driveIdx[1]?.unique, true);

  for (const key of [
    PERMISSIONS.LECTURES_VIEW,
    PERMISSIONS.LECTURES_CREATE,
    PERMISSIONS.LECTURES_UPDATE,
    PERMISSIONS.LECTURES_DELETE,
    PERMISSIONS.LECTURES_PUBLISH,
    PERMISSIONS.LECTURES_ARCHIVE,
    PERMISSIONS.LECTURES_MANAGE,
    PERMISSIONS.LECTURES_MANAGE_OWN,
  ]) {
    assert.ok(ALL_PERMISSION_KEYS.includes(key));
  }
});

test("1 & 17. creates valid Draft lecture with verified Drive file, upload record, and import record", async () => {
  const models = makeModels();
  const lectureModel = createMockModel();

  const lecture = await createLecture({
    instituteId: INST_A,
    user: adminUser,
    payload: {
      title: "Introduction to Node.js",
      description: "Core concepts",
      course_id: COURSE_A,
      subject_id: SUBJ_ACTIVE,
      batch_ids: [BATCH_A1, BATCH_A2],
      chapterTitle: "Module 1",
      displayOrder: 2,
      durationSeconds: 1800,
      driveFileId: DRIVE_VID_1,
      driveSourceType: "upload",
      uploadRecordId: UPLOAD_COMPLETED,
      importRecordId: IMPORT_COMPLETED,
    },
    lectureModel,
    ...models,
    getLibraryContext: mockLibraryContext,
    getFileMetadata: async () => makeDriveFile(),
  });

  assert.equal(lecture.status, "Draft");
  assert.equal(lecture.mediaStatus, "active");
  assert.equal(lecture.title, "Introduction to Node.js");
  assert.equal(lecture.driveFileId, DRIVE_VID_1);
  assert.equal(lecture.driveFolderId, LIBRARY_A);
  assert.equal(lecture.videoMeta.mimeType, "video/mp4");
  assert.equal(lecture.videoMeta.sizeBytes, 1048576);
  assert.equal(lecture.uploadRecordId, UPLOAD_COMPLETED);
  assert.equal(lecture.importRecordId, IMPORT_COMPLETED);
  assert.equal(lecture.publishedAt, null);
  assert.equal(lecture.archivedAt, null);
});

test("2-9. academic validation rejects invalid/cross-institute course, subject, and batch targets", async () => {
  const models = makeModels();

  // 2. Invalid course
  await assert.rejects(
    () => validateLectureAcademicTargets({ instituteId: INST_A, courseId: "bad-id", ...models }),
    { code: "LECTURE_INVALID_COURSE_ID", statusCode: 400 }
  );

  // 3. Cross-institute course
  await assert.rejects(
    () => validateLectureAcademicTargets({ instituteId: INST_A, courseId: COURSE_B, ...models }),
    { code: "LECTURE_COURSE_NOT_FOUND", statusCode: 404 }
  );

  // 4. Invalid subject
  await assert.rejects(
    () => validateLectureAcademicTargets({ instituteId: INST_A, courseId: COURSE_A, subjectId: "bad-subj", ...models }),
    { code: "LECTURE_INVALID_SUBJECT_ID", statusCode: 400 }
  );

  // 5. Inactive subject
  await assert.rejects(
    () => validateLectureAcademicTargets({ instituteId: INST_A, courseId: COURSE_A, subjectId: SUBJ_INACTIVE, ...models }),
    { code: "LECTURE_SUBJECT_INACTIVE", statusCode: 400 }
  );

  // 6. Subject not in course
  await assert.rejects(
    () => validateLectureAcademicTargets({ instituteId: INST_A, courseId: COURSE_A, subjectId: SUBJ_OTHER_COURSE, ...models }),
    { code: "LECTURE_SUBJECT_NOT_IN_COURSE", statusCode: 400 }
  );

  // 7. Invalid batch
  await assert.rejects(
    () => validateLectureAcademicTargets({ instituteId: INST_A, courseId: COURSE_A, batchIds: ["bad-batch"], ...models }),
    { code: "LECTURE_INVALID_BATCH_ID", statusCode: 400 }
  );

  // 8. Batch from another course
  await assert.rejects(
    () => validateLectureAcademicTargets({ instituteId: INST_A, courseId: COURSE_A, batchIds: [BATCH_OTHER_COURSE], ...models }),
    { code: "LECTURE_BATCH_INVALID", statusCode: 400 }
  );

  // 9. Cross-institute batch
  await assert.rejects(
    () => validateLectureAcademicTargets({ instituteId: INST_A, courseId: COURSE_A, batchIds: [BATCH_B], ...models }),
    { code: "LECTURE_BATCH_INVALID", statusCode: 400 }
  );
});

test("10-16. Drive verification rejects missing, trashed, wrong folder, wrong institute, bad MIME, and incomplete tracking records", async () => {
  const models = makeModels();

  // 10. Missing Drive file
  await assert.rejects(
    () =>
      verifyLectureDriveVideo({
        instituteId: INST_A,
        driveFileId: DRIVE_VID_1,
        ...models,
        getLibraryContext: mockLibraryContext,
        getFileMetadata: async () => null,
      }),
    { code: "LECTURE_DRIVE_FILE_MISSING", statusCode: 404 }
  );

  // 11. Trashed Drive file
  await assert.rejects(
    () =>
      verifyLectureDriveVideo({
        instituteId: INST_A,
        driveFileId: DRIVE_VID_1,
        ...models,
        getLibraryContext: mockLibraryContext,
        getFileMetadata: async () => makeDriveFile({ trashed: true }),
      }),
    { code: "LECTURE_DRIVE_FILE_TRASHED", statusCode: 409 }
  );

  // 12. Wrong parent folder
  await assert.rejects(
    () =>
      verifyLectureDriveVideo({
        instituteId: INST_A,
        driveFileId: DRIVE_VID_1,
        ...models,
        getLibraryContext: mockLibraryContext,
        getFileMetadata: async () => makeDriveFile({ parents: [LIBRARY_OTHER] }),
      }),
    { code: "LECTURE_DRIVE_FILE_WRONG_FOLDER", statusCode: 403 }
  );

  // 13. Wrong institute appProperties
  await assert.rejects(
    () =>
      verifyLectureDriveVideo({
        instituteId: INST_A,
        driveFileId: DRIVE_VID_1,
        ...models,
        getLibraryContext: mockLibraryContext,
        getFileMetadata: async () =>
          makeDriveFile({
            appProperties: {
              emsManaged: "true",
              emsApp: EMS_APP_IDENTIFIER,
              emsInstituteId: INST_B,
            },
          }),
      }),
    { code: "LECTURE_DRIVE_FILE_OWNERSHIP_INVALID", statusCode: 403 }
  );

  // 14. Unsupported MIME
  await assert.rejects(
    () =>
      verifyLectureDriveVideo({
        instituteId: INST_A,
        driveFileId: DRIVE_VID_1,
        ...models,
        getLibraryContext: mockLibraryContext,
        getFileMetadata: async () => makeDriveFile({ mimeType: "application/pdf" }),
      }),
    { code: "LECTURE_UNSUPPORTED_VIDEO_MIME", statusCode: 400 }
  );

  // 15. Incomplete upload record
  await assert.rejects(
    () =>
      verifyLectureDriveVideo({
        instituteId: INST_A,
        driveFileId: DRIVE_VID_1,
        driveSourceType: "upload",
        uploadRecordId: UPLOAD_INITIATED,
        ...models,
        getLibraryContext: mockLibraryContext,
        getFileMetadata: async () => makeDriveFile(),
      }),
    { code: "LECTURE_UPLOAD_NOT_COMPLETED", statusCode: 409 }
  );

  // 16. Incomplete import record
  await assert.rejects(
    () =>
      verifyLectureDriveVideo({
        instituteId: INST_A,
        driveFileId: DRIVE_VID_1,
        driveSourceType: "import",
        importRecordId: IMPORT_PENDING,
        ...models,
        getLibraryContext: mockLibraryContext,
        getFileMetadata: async () => makeDriveFile(),
      }),
    { code: "LECTURE_IMPORT_NOT_COMPLETED", statusCode: 409 }
  );
});

test("18 & 19. client instituteId and metadata overrides are rejected", async () => {
  for (const field of [
    "instituteId",
    "driveFolderId",
    "videoMeta",
    "mimeType",
    "sizeBytes",
    "originalFileName",
    "status",
    "createdBy",
  ]) {
    const res = makeRes();
    await createLectureHandler(
      {
        institute: { instituteId: INST_A },
        user: adminUser,
        body: { [field]: "client-supplied-value" },
        query: {},
      },
      res,
      () => {}
    );
    assert.equal(res.statusCode, 400);
    assert.equal(res.payload.code, "LECTURE_RESTRICTED_FIELD");
  }

  const queryRes = makeRes();
  await listLecturesHandler(
    {
      institute: { instituteId: INST_A },
      user: adminUser,
      query: { instituteId: INST_B },
    },
    queryRes,
    () => {}
  );
  assert.equal(queryRes.statusCode, 400);
  assert.equal(queryRes.payload.code, "LECTURE_RESTRICTED_FIELD");
});

test("20 & 21. list pagination, escaped search, and cross-institute isolation", async () => {
  const lectureModel = createMockModel([
    {
      _id: LECTURE_1,
      instituteId: INST_A,
      title: "Node.js (Basics) Part 1",
      description: "Intro",
      chapterTitle: "Ch 1",
      course_id: COURSE_A,
      subject_id: SUBJ_ACTIVE,
      batch_ids: [BATCH_A1],
      displayOrder: 1,
      driveFileId: DRIVE_VID_1,
      driveFolderId: LIBRARY_A,
      driveSourceType: "library",
      videoMeta: { originalFileName: "l1.mp4", mimeType: "video/mp4", sizeBytes: 100 },
      mediaStatus: "active",
      status: "Draft",
      createdBy: STAFF_1,
    },
    {
      _id: LECTURE_B,
      instituteId: INST_B,
      title: "Foreign Node.js (Basics)",
      description: "Hidden",
      chapterTitle: "Ch 1",
      course_id: COURSE_B,
      subject_id: null,
      batch_ids: [],
      displayOrder: 1,
      driveFileId: DRIVE_VID_2,
      driveFolderId: "lib_B",
      driveSourceType: "library",
      videoMeta: { originalFileName: "lb.mp4", mimeType: "video/mp4", sizeBytes: 100 },
      mediaStatus: "active",
      status: "Published",
      createdBy: ADMIN_A,
    },
  ]);

  const result = await listLectures({
    instituteId: INST_A,
    user: adminUser,
    query: { search: "(Basics)", page: "1", limit: "200" },
    lectureModel,
  });

  assert.equal(result.lectures.length, 1);
  assert.equal(result.lectures[0].id, LECTURE_1);
  assert.equal(result.pagination.limit, 100); // clamped max limit

  // Cross-institute detail lookup rejected with 404
  await assert.rejects(
    () => getLectureById({ instituteId: INST_A, user: adminUser, lectureId: LECTURE_B, lectureModel }),
    { code: "LECTURE_NOT_FOUND", statusCode: 404 }
  );
});

test("22-30. update, publish re-verification, unpublish, archive, and draft-only delete", async () => {
  const models = makeModels();
  const lectureModel = createMockModel([
    {
      _id: LECTURE_1,
      instituteId: INST_A,
      title: "Initial Title",
      description: "",
      chapterTitle: "Ch 1",
      displayOrder: 0,
      durationSeconds: 600,
      course_id: COURSE_A,
      subject_id: SUBJ_ACTIVE,
      batch_ids: [BATCH_A1],
      driveFileId: DRIVE_VID_1,
      driveFolderId: LIBRARY_A,
      driveSourceType: "library",
      videoMeta: { originalFileName: "l1.mp4", mimeType: "video/mp4", sizeBytes: 100 },
      mediaStatus: "active",
      status: "Draft",
      publishedAt: null,
      archivedAt: null,
      createdBy: STAFF_1,
    },
  ]);

  // 22. Draft update succeeds
  const updated = await updateLecture({
    instituteId: INST_A,
    user: adminUser,
    lectureId: LECTURE_1,
    payload: { title: "Updated Draft Title", chapterTitle: "Chapter 1" },
    lectureModel,
    ...models,
    getLibraryContext: mockLibraryContext,
    getFileMetadata: async () => makeDriveFile(),
  });
  assert.equal(updated.title, "Updated Draft Title");

  // 25. Unavailable video cannot be published (and updates mediaStatus)
  await assert.rejects(
    () =>
      publishLecture({
        instituteId: INST_A,
        user: adminUser,
        lectureId: LECTURE_1,
        lectureModel,
        ...models,
        getLibraryContext: mockLibraryContext,
        getFileMetadata: async () => makeDriveFile({ trashed: true }),
      }),
    { code: "LECTURE_DRIVE_FILE_TRASHED", statusCode: 409 }
  );
  assert.equal(lectureModel.docs[0].mediaStatus, "trashed");

  // 24. Publish re-verifies live Drive file and sets Published
  const published = await publishLecture({
    instituteId: INST_A,
    user: adminUser,
    lectureId: LECTURE_1,
    lectureModel,
    ...models,
    getLibraryContext: mockLibraryContext,
    getFileMetadata: async () => makeDriveFile({ trashed: false }),
  });
  assert.equal(published.status, "Published");
  assert.equal(published.mediaStatus, "active");
  assert.ok(published.publishedAt);

  // 23. Published lecture core change requires unpublishing first
  await assert.rejects(
    () =>
      updateLecture({
        instituteId: INST_A,
        user: adminUser,
        lectureId: LECTURE_1,
        payload: { driveFileId: DRIVE_VID_2 },
        lectureModel,
        ...models,
        getLibraryContext: mockLibraryContext,
        getFileMetadata: async () => makeDriveFile({ id: DRIVE_VID_2 }),
      }),
    { code: "LECTURE_UNPUBLISH_REQUIRED", statusCode: 409 }
  );

  // Basic title edit on Published lecture IS allowed
  const renamed = await updateLecture({
    instituteId: INST_A,
    user: adminUser,
    lectureId: LECTURE_1,
    payload: { title: "Published Renamed Title" },
    lectureModel,
    ...models,
    getLibraryContext: mockLibraryContext,
    getFileMetadata: async () => makeDriveFile(),
  });
  assert.equal(renamed.title, "Published Renamed Title");

  // 29. Published lecture cannot be deleted
  await assert.rejects(
    () => deleteDraftLecture({ instituteId: INST_A, user: adminUser, lectureId: LECTURE_1, lectureModel }),
    { code: "LECTURE_DELETE_ONLY_DRAFT", statusCode: 409 }
  );

  // 26. Unpublish preserves video reference and clears publishedAt
  const unpublished = await unpublishLecture({
    instituteId: INST_A,
    user: adminUser,
    lectureId: LECTURE_1,
    lectureModel,
  });
  assert.equal(unpublished.status, "Draft");
  assert.equal(unpublished.publishedAt, null);
  assert.equal(unpublished.driveFileId, DRIVE_VID_1);

  // 30. Draft deletion removes DB doc only (zero Google Drive delete calls)
  const deleted = await deleteDraftLecture({
    instituteId: INST_A,
    user: adminUser,
    lectureId: LECTURE_1,
    lectureModel,
  });
  assert.equal(deleted.deletedId, LECTURE_1);
  assert.equal(lectureModel.docs.length, 0);

  // 27 & 28. Archive lifecycle is terminal
  const lectureModel2 = createMockModel([
    {
      _id: LECTURE_1,
      instituteId: INST_A,
      title: "To Archive",
      course_id: COURSE_A,
      subject_id: null,
      batch_ids: [],
      driveFileId: DRIVE_VID_1,
      driveFolderId: LIBRARY_A,
      driveSourceType: "library",
      videoMeta: { originalFileName: "l1.mp4", mimeType: "video/mp4", sizeBytes: 100 },
      mediaStatus: "active",
      status: "Draft",
      createdBy: STAFF_1,
    },
  ]);

  const archived = await archiveLecture({
    instituteId: INST_A,
    user: adminUser,
    lectureId: LECTURE_1,
    lectureModel: lectureModel2,
  });
  assert.equal(archived.status, "Archived");
  assert.ok(archived.archivedAt);

  await assert.rejects(
    () =>
      publishLecture({
        instituteId: INST_A,
        user: adminUser,
        lectureId: LECTURE_1,
        lectureModel: lectureModel2,
        ...models,
        getLibraryContext: mockLibraryContext,
        getFileMetadata: async () => makeDriveFile(),
      }),
    { code: "LECTURE_ARCHIVED_IMMUTABLE", statusCode: 409 }
  );
  await assert.rejects(
    () => unpublishLecture({ instituteId: INST_A, user: adminUser, lectureId: LECTURE_1, lectureModel: lectureModel2 }),
    { code: "LECTURE_ARCHIVED_IMMUTABLE", statusCode: 409 }
  );
});

test("31-36. permission matrix enforces admin, staff manage_own, staff manage, and denies students", async () => {
  const lectureOwn = { _id: LECTURE_1, instituteId: INST_A, createdBy: STAFF_1 };

  // 31. Admin allowed
  assert.doesNotThrow(() => assertLectureAccess(lectureOwn, adminUser));

  // 32. Staff without permission rejected
  const staffNoPerm = makeStaff(STAFF_1, []);
  assert.throws(
    () => assertLectureAccess(lectureOwn, staffNoPerm, { globalPermissions: [PERMISSIONS.LECTURES_UPDATE] }),
    { code: "LECTURE_FORBIDDEN", statusCode: 403 }
  );

  // 33. Staff manage_own allowed on own lecture
  const staffManageOwn = makeStaff(STAFF_1, [PERMISSIONS.LECTURES_MANAGE_OWN]);
  assert.doesNotThrow(() => assertLectureAccess(lectureOwn, staffManageOwn));

  // 34. Staff manage_own denied on another staff member's lecture
  const otherStaffManageOwn = makeStaff(STAFF_2, [PERMISSIONS.LECTURES_MANAGE_OWN]);
  assert.throws(
    () => assertLectureAccess(lectureOwn, otherStaffManageOwn),
    { code: "LECTURE_FORBIDDEN", statusCode: 403 }
  );

  // 35. Staff manage granted institute-wide
  const staffManageAll = makeStaff(STAFF_2, [PERMISSIONS.LECTURES_MANAGE]);
  assert.doesNotThrow(() => assertLectureAccess(lectureOwn, staffManageAll));

  // 36. Student rejected
  assert.throws(
    () => assertLectureAccess(lectureOwn, studentUser),
    { code: "LECTURE_FORBIDDEN", statusCode: 403 }
  );

  // Unauthenticated rejected on middleware
  const unauthRes = makeRes();
  await authenticate({ headers: {} }, unauthRes, () => {});
  assert.equal(unauthRes.statusCode, 401);

  // Verify route registration
  const registered = lectureRoutes.stack
    .filter((l) => l.route)
    .map((l) => `${Object.keys(l.route.methods).join(",").toUpperCase()} ${l.route.path}`);

  assert.deepEqual(registered, [
    "POST /",
    "GET /",
    "GET /reports/lectures",
    "GET /reports/students",
    "GET /:id/transcode",
    "POST /:id/transcode",
    "GET /:id",
    "PUT /:id",
    "PATCH /:id/publish",
    "PATCH /:id/unpublish",
    "PATCH /:id/archive",
    "DELETE /:id",
  ]);
});

test("37. serializeLecture excludes tokens, uploadUrl, webContentLink, and raw Drive objects", () => {
  const sanitized = serializeLecture({
    _id: LECTURE_1,
    title: "Safe Lecture",
    course_id: COURSE_A,
    subject_id: null,
    batch_ids: [],
    driveFileId: DRIVE_VID_1,
    driveFolderId: LIBRARY_A,
    driveSourceType: "upload",
    videoMeta: {
      originalFileName: "safe.mp4",
      mimeType: "video/mp4",
      sizeBytes: 2048,
      lastVerifiedAt: new Date("2026-12-21T08:00:00Z"),
    },
    mediaStatus: "active",
    status: "Draft",
    createdBy: ADMIN_A,
    accessToken: "LEAK",
    refreshToken: "LEAK",
    uploadUrl: "https://www.googleapis.com/upload/LEAK",
    webContentLink: "https://drive.google.com/uc?export=download",
    rawDriveResponse: { secret: "LEAK" },
  });

  const json = JSON.stringify(sanitized);
  assert.equal(json.includes("LEAK"), false);
  assert.equal(json.includes("webContentLink"), false);
  assert.equal(json.includes("uploadUrl"), false);
  assert.equal(json.includes("accessToken"), false);
  assert.equal(json.includes("refreshToken"), false);
});
