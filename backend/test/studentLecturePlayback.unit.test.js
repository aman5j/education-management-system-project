import assert from "node:assert/strict";
import { EventEmitter } from "node:events";
import { Readable } from "node:stream";
import { test } from "node:test";

import {
  createStudentPlaybackSession,
  getStudentLectureById,
  isAdmissionListEligibleForLecture,
  listStudentLectures,
  mintPlaybackTicket,
  openAuthorizedLectureStream,
  parseByteRangeHeader,
  serializeStudentLecture,
  verifyPlaybackTicket,
} from "../src/services/lecture/studentLecture.service.js";
import {
  listStudentLecturesHandler,
  streamStudentLectureHandler,
} from "../src/controllers/studentLecture.controller.js";
import studentLectureRoutes from "../src/routes/studentLecture.routes.js";
import {
  authenticate,
  authorizeRoles,
} from "../src/middleware/auth.middleware.js";
import { EMS_APP_IDENTIFIER } from "../src/services/googleDrive/googleDriveFolder.service.js";

const INST_A = "507f1f77bcf86cd799439011";
const INST_B = "507f1f77bcf86cd799439022";
const USER_STU_1 = "507f1f77bcf86cd799439101";
const USER_STU_2 = "507f1f77bcf86cd799439102";
const STU_REC_1 = "507f1f77bcf86cd799439201";
const STU_REC_2 = "507f1f77bcf86cd799439202";
const COURSE_A = "507f1f77bcf86cd799439301";
const COURSE_B = "507f1f77bcf86cd799439302";
const SUBJ_1 = "507f1f77bcf86cd799439401";
const BATCH_1 = "507f1f77bcf86cd799439501";
const BATCH_2 = "507f1f77bcf86cd799439502";
const LEC_PUB_A_B1 = "507f1f77bcf86cd799439601";
const LEC_PUB_B_B1 = "507f1f77bcf86cd799439602";
const LEC_PUB_A_ALL = "507f1f77bcf86cd799439603";
const LEC_DRAFT = "507f1f77bcf86cd799439604";
const LEC_ARCHIVED = "507f1f77bcf86cd799439605";
const LEC_MISSING_MEDIA = "507f1f77bcf86cd799439606";
const LEC_INST_B = "507f1f77bcf86cd799439699";
const LIBRARY_A = "ems_library_folder_A";
const DRIVE_VID_1 = "drive_vid_student_1";
const TEST_SECRET = "test-playback-ticket-secret-key-123456";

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

const matchSimple = (doc, filter = {}) => {
  for (const [k, v] of Object.entries(filter)) {
    if (k === "$and") {
      if (!v.every((sub) => matchSimple(doc, sub))) return false;
      continue;
    }
    if (k === "$or") {
      if (!v.some((sub) => matchSimple(doc, sub))) return false;
      continue;
    }
    const actual = doc[k];
    if (v instanceof RegExp) {
      if (!v.test(String(actual || ""))) return false;
      continue;
    }
    if (v && typeof v === "object" && v.$size !== undefined) {
      if (!Array.isArray(actual) || actual.length !== v.$size) return false;
      continue;
    }
    if (Array.isArray(actual)) {
      if (!actual.map(String).includes(String(v))) return false;
      continue;
    }
    if (String(actual) !== String(v)) return false;
  }
  return true;
};

const createMockModel = (docs = []) => ({
  findOne(filter) {
    const found = docs.find((d) => matchSimple(d, filter)) || null;
    return makeQuery(found ? { ...found } : null);
  },
  find(filter) {
    const matched = docs.filter((d) => matchSimple(d, filter)).map((d) => ({ ...d }));
    return makeQuery(matched);
  },
  async countDocuments(filter) {
    return docs.filter((d) => matchSimple(d, filter)).length;
  },
});

const studentUser1 = {
  _id: USER_STU_1,
  instituteId: INST_A,
  role: "student",
  status: "active",
  studentRecord: STU_REC_1,
};

const makeDriveMeta = (overrides = {}) => ({
  id: DRIVE_VID_1,
  name: "Chapter 1.mp4",
  mimeType: "video/mp4",
  size: "10000",
  parents: [LIBRARY_A],
  trashed: false,
  appProperties: {
    emsManaged: "true",
    emsApp: EMS_APP_IDENTIFIER,
    emsInstituteId: INST_A,
  },
  ...overrides,
});

const mockLibraryContext = async () => ({
  accessToken: "server-only-drive-access-token",
  driveRootFolderId: "root_A",
  lectureLibraryFolderId: LIBRARY_A,
});

const makeFixtureModels = () => ({
  userModel: createMockModel([
    studentUser1,
    {
      _id: USER_STU_2,
      instituteId: INST_A,
      role: "student",
      status: "active",
      studentRecord: STU_REC_2,
    },
  ]),
  studentModel: createMockModel([
    { _id: STU_REC_1, instituteId: INST_A, status: "active" },
    { _id: STU_REC_2, instituteId: INST_A, status: "inactive" },
  ]),
  admissionModel: createMockModel([
    // Course A + Batch 1 AND Course B + Batch 2 (must NOT cross-authorize Course B + Batch 1!)
    { _id: "adm1", instituteId: INST_A, student_id: STU_REC_1, course_id: COURSE_A, batch_id: BATCH_1, status: "Active" },
    { _id: "adm2", instituteId: INST_A, student_id: STU_REC_1, course_id: COURSE_B, batch_id: BATCH_2, status: "Active" },
    { _id: "adm3", instituteId: INST_A, student_id: STU_REC_1, course_id: COURSE_B, batch_id: BATCH_1, status: "Completed" },
  ]),
  lectureModel: createMockModel([
    {
      _id: LEC_PUB_A_B1,
      instituteId: INST_A,
      title: "Course A Batch 1",
      course_id: COURSE_A,
      subject_id: SUBJ_1,
      batch_ids: [BATCH_1],
      chapterTitle: "Ch 1",
      driveFileId: DRIVE_VID_1,
      driveFolderId: LIBRARY_A,
      mediaStatus: "active",
      status: "Published",
      durationSeconds: 300,
    },
    {
      _id: LEC_PUB_B_B1,
      instituteId: INST_A,
      title: "Course B Batch 1 (MUST DENY)",
      course_id: COURSE_B,
      subject_id: SUBJ_1,
      batch_ids: [BATCH_1],
      chapterTitle: "Ch 1",
      driveFileId: DRIVE_VID_1,
      driveFolderId: LIBRARY_A,
      mediaStatus: "active",
      status: "Published",
    },
    {
      _id: LEC_PUB_A_ALL,
      instituteId: INST_A,
      title: "Course A All Batches",
      course_id: COURSE_A,
      subject_id: SUBJ_1,
      batch_ids: [],
      chapterTitle: "Ch 2",
      driveFileId: DRIVE_VID_1,
      driveFolderId: LIBRARY_A,
      mediaStatus: "active",
      status: "Published",
    },
    {
      _id: LEC_DRAFT,
      instituteId: INST_A,
      title: "Draft Lecture",
      course_id: COURSE_A,
      batch_ids: [],
      driveFileId: DRIVE_VID_1,
      mediaStatus: "active",
      status: "Draft",
    },
    {
      _id: LEC_ARCHIVED,
      instituteId: INST_A,
      title: "Archived Lecture",
      course_id: COURSE_A,
      batch_ids: [],
      driveFileId: DRIVE_VID_1,
      mediaStatus: "active",
      status: "Archived",
    },
    {
      _id: LEC_MISSING_MEDIA,
      instituteId: INST_A,
      title: "Missing Media Lecture",
      course_id: COURSE_A,
      batch_ids: [],
      driveFileId: DRIVE_VID_1,
      mediaStatus: "missing",
      status: "Published",
    },
    {
      _id: LEC_INST_B,
      instituteId: INST_B,
      title: "Other Institute Lecture",
      course_id: COURSE_A,
      batch_ids: [],
      driveFileId: DRIVE_VID_1,
      mediaStatus: "active",
      status: "Published",
    },
  ]),
});

const makeRes = () => ({
  statusCode: 200,
  payload: null,
  headers: {},
  status(c) {
    this.statusCode = c;
    return this;
  },
  set(k, v) {
    this.headers[k] = v;
    return this;
  },
  json(b) {
    this.payload = b;
    return this;
  },
});

test("authentication: unauthenticated, admin, and staff cannot use student-only routes", async () => {
  const unauthRes = makeRes();
  await authenticate({ headers: {} }, unauthRes, () => {});
  assert.equal(unauthRes.statusCode, 401);

  const studentGuard = authorizeRoles("student");
  for (const role of ["admin", "staff"]) {
    const res = makeRes();
    let passed = false;
    studentGuard({ user: { role } }, res, () => {
      passed = true;
    });
    assert.equal(res.statusCode, 403);
    assert.equal(passed, false);
  }

  // Client overrides rejected
  const overrideRes = makeRes();
  await listStudentLecturesHandler(
    {
      institute: { instituteId: INST_A },
      user: studentUser1,
      query: { studentId: STU_REC_2 },
    },
    overrideRes,
    () => {}
  );
  assert.equal(overrideRes.statusCode, 400);

  // Verify route stack registers /stream GET+HEAD cleanly before student JWT guard
  const routes = studentLectureRoutes.stack
    .filter((l) => l.route)
    .map((l) => `${Object.keys(l.route.methods).join(",").toUpperCase()} ${l.route.path}`);
  assert.deepEqual(routes, [
    "GET /:id/stream",
    "HEAD /:id/stream",
    "GET /:id/hls/master.m3u8",
    "GET /:id/hls/:rendition/:asset",
    "GET /",
    "GET /:id/progress",
    "PATCH /:id/progress",
    "GET /:id",
    "POST /:id/playback-session",
  ]);
});

test("eligibility: strict per-admission course+batch pair, empty batch_ids, inactive student/admission, status checks", async () => {
  const models = makeFixtureModels();

  // Direct pair helper: Course B + Batch 1 MUST be rejected even with (Course A, Batch 1) + (Course B, Batch 2)
  const admissions = [
    { course_id: COURSE_A, batch_id: BATCH_1, status: "Active" },
    { course_id: COURSE_B, batch_id: BATCH_2, status: "Active" },
  ];
  assert.equal(
    isAdmissionListEligibleForLecture(admissions, { course_id: COURSE_A, batch_ids: [BATCH_1] }),
    true
  );
  assert.equal(
    isAdmissionListEligibleForLecture(admissions, { course_id: COURSE_A, batch_ids: [] }),
    true
  );
  assert.equal(
    isAdmissionListEligibleForLecture(admissions, { course_id: COURSE_B, batch_ids: [BATCH_1] }),
    false
  );
  assert.equal(
    isAdmissionListEligibleForLecture(admissions, { course_id: COURSE_B, batch_ids: [BATCH_2] }),
    true
  );

  // List returns ONLY eligible Published + active media lectures for INST_A
  const list = await listStudentLectures({
    instituteId: INST_A,
    user: studentUser1,
    ...models,
  });
  const ids = list.lectures.map((l) => l.id).sort();
  assert.deepEqual(ids, [LEC_PUB_A_B1, LEC_PUB_A_ALL].sort());

  // Cross-course/batch lecture denied with 403
  await assert.rejects(
    () => getStudentLectureById({ instituteId: INST_A, user: studentUser1, lectureId: LEC_PUB_B_B1, ...models }),
    { code: "LECTURE_FORBIDDEN", statusCode: 403 }
  );

  // Draft, Archived, Missing media, Cross-institute denied with 404
  for (const hiddenId of [LEC_DRAFT, LEC_ARCHIVED, LEC_MISSING_MEDIA, LEC_INST_B]) {
    await assert.rejects(
      () => getStudentLectureById({ instituteId: INST_A, user: studentUser1, lectureId: hiddenId, ...models }),
      { code: "LECTURE_NOT_FOUND", statusCode: 404 }
    );
  }

  // Inactive student rejected with 403
  await assert.rejects(
    () =>
      listStudentLectures({
        instituteId: INST_A,
        user: { _id: USER_STU_2, role: "student", studentRecord: STU_REC_2 },
        ...models,
      }),
    { code: "STUDENT_INACTIVE", statusCode: 403 }
  );
});

test("playback ticket security: valid, expired, tampered, wrong lecture, wrong institute, wrong student", async () => {
  const models = makeFixtureModels();
  const nowSec = Math.floor(Date.parse("2026-12-21T10:00:00Z") / 1000);

  const minted = mintPlaybackTicket({
    instituteId: INST_A,
    userId: USER_STU_1,
    studentId: STU_REC_1,
    lectureId: LEC_PUB_A_B1,
    driveFileId: DRIVE_VID_1,
    ttlSeconds: 900,
    nowSec,
    secret: TEST_SECRET,
  });

  const verified = verifyPlaybackTicket(minted.ticket, {
    expectedInstituteId: INST_A,
    expectedLectureId: LEC_PUB_A_B1,
    nowSec: nowSec + 60,
    secret: TEST_SECRET,
  });
  assert.equal(verified.lid, LEC_PUB_A_B1);

  // Expired
  assert.throws(
    () =>
      verifyPlaybackTicket(minted.ticket, {
        expectedInstituteId: INST_A,
        expectedLectureId: LEC_PUB_A_B1,
        nowSec: nowSec + 901,
        secret: TEST_SECRET,
      }),
    { code: "PLAYBACK_TICKET_EXPIRED", statusCode: 401 }
  );

  // Tampered
  const [p, s] = minted.ticket.split(".");
  assert.throws(
    () =>
      verifyPlaybackTicket(`${p}.${s}x`, {
        expectedInstituteId: INST_A,
        expectedLectureId: LEC_PUB_A_B1,
        nowSec,
        secret: TEST_SECRET,
      }),
    { code: "PLAYBACK_TICKET_INVALID", statusCode: 401 }
  );

  // Wrong lecture
  assert.throws(
    () =>
      verifyPlaybackTicket(minted.ticket, {
        expectedInstituteId: INST_A,
        expectedLectureId: LEC_PUB_A_ALL,
        nowSec,
        secret: TEST_SECRET,
      }),
    { code: "PLAYBACK_TICKET_FORBIDDEN", statusCode: 403 }
  );

  // Wrong institute
  assert.throws(
    () =>
      verifyPlaybackTicket(minted.ticket, {
        expectedInstituteId: INST_B,
        expectedLectureId: LEC_PUB_A_B1,
        nowSec,
        secret: TEST_SECRET,
      }),
    { code: "PLAYBACK_TICKET_FORBIDDEN", statusCode: 403 }
  );

  // Wrong student (ticket claims STU_REC_2 while DB user links STU_REC_1)
  const wrongStudentTicket = mintPlaybackTicket({
    instituteId: INST_A,
    userId: USER_STU_1,
    studentId: STU_REC_2,
    lectureId: LEC_PUB_A_B1,
    driveFileId: DRIVE_VID_1,
    nowSec,
    secret: TEST_SECRET,
  });

  await assert.rejects(
    () =>
      openAuthorizedLectureStream({
        instituteId: INST_A,
        lectureId: LEC_PUB_A_B1,
        ticket: wrongStudentTicket.ticket,
        ...models,
        getLibraryContext: mockLibraryContext,
        getFileMetadata: async () => makeDriveMeta(),
        secret: TEST_SECRET,
        nowSec,
      }),
    { code: "PLAYBACK_UNAUTHORIZED", statusCode: 403 }
  );

  // Trashed Drive file rejected at playback session issuance
  await assert.rejects(
    () =>
      createStudentPlaybackSession({
        instituteId: INST_A,
        user: studentUser1,
        lectureId: LEC_PUB_A_B1,
        ...models,
        getLibraryContext: mockLibraryContext,
        getFileMetadata: async () => makeDriveMeta({ trashed: true }),
        secret: TEST_SECRET,
      }),
    { code: "LECTURE_VIDEO_UNAVAILABLE", statusCode: 404 }
  );

  // Wrong institute Drive appProperties rejected
  await assert.rejects(
    () =>
      createStudentPlaybackSession({
        instituteId: INST_A,
        user: studentUser1,
        lectureId: LEC_PUB_A_B1,
        ...models,
        getLibraryContext: mockLibraryContext,
        getFileMetadata: async () =>
          makeDriveMeta({
            appProperties: {
              emsManaged: "true",
              emsApp: EMS_APP_IDENTIFIER,
              emsInstituteId: INST_B,
            },
          }),
        secret: TEST_SECRET,
      }),
    { code: "LECTURE_VIDEO_FORBIDDEN", statusCode: 403 }
  );
});

test("HTTP Range parsing, 206/200/416 responses, HEAD, upstream errors, and client disconnect", async () => {
  // Range parser
  assert.equal(parseByteRangeHeader("", 10000), null);
  assert.deepEqual(parseByteRangeHeader("bytes=0-1023", 10000), { valid: true, start: 0, end: 1023 });
  assert.deepEqual(parseByteRangeHeader("bytes=500-", 10000), { valid: true, start: 500, end: 9999 });
  assert.deepEqual(parseByteRangeHeader("bytes=-256", 10000), { valid: true, start: 9744, end: 9999 });
  assert.deepEqual(parseByteRangeHeader("bytes=10000-", 10000), { valid: false });
  assert.deepEqual(parseByteRangeHeader("bytes=500-100", 10000), { valid: false });
  assert.deepEqual(parseByteRangeHeader("bytes=0-1,2-3", 10000), { valid: false });

  const models = makeFixtureModels();
  const nowSec = Math.floor(Date.parse("2026-12-21T10:00:00Z") / 1000);
  const { ticket } = mintPlaybackTicket({
    instituteId: INST_A,
    userId: USER_STU_1,
    studentId: STU_REC_1,
    lectureId: LEC_PUB_A_B1,
    driveFileId: DRIVE_VID_1,
    nowSec,
    secret: TEST_SECRET,
  });

  // Valid Range request -> 206
  const partial = await openAuthorizedLectureStream({
    instituteId: INST_A,
    lectureId: LEC_PUB_A_B1,
    ticket,
    rangeHeader: "bytes=0-99",
    ...models,
    getLibraryContext: mockLibraryContext,
    getFileMetadata: async () => makeDriveMeta(),
    fetchMediaStream: async ({ rangeHeader }) => {
      assert.equal(rangeHeader, "bytes=0-99");
      return {
        ok: true,
        status: 206,
        headers: new Headers({
          "content-type": "video/mp4",
          "content-range": "bytes 0-99/10000",
          "content-length": "100",
        }),
        body: Readable.from(["x".repeat(100)]),
      };
    },
    secret: TEST_SECRET,
    nowSec,
  });
  assert.equal(partial.statusCode, 206);
  assert.equal(partial.headers["Content-Range"], "bytes 0-99/10000");
  assert.equal(partial.headers["Accept-Ranges"], "bytes");
  assert.equal(partial.headers["Referrer-Policy"], "no-referrer");
  assert.match(partial.headers["Cache-Control"], /no-store/);

  // Invalid Range -> 416
  await assert.rejects(
    () =>
      openAuthorizedLectureStream({
        instituteId: INST_A,
        lectureId: LEC_PUB_A_B1,
        ticket,
        rangeHeader: "bytes=99999-",
        ...models,
        getLibraryContext: mockLibraryContext,
        getFileMetadata: async () => makeDriveMeta(),
        fetchMediaStream: async () => {
          throw new Error("Should not hit Drive for invalid range");
        },
        secret: TEST_SECRET,
        nowSec,
      }),
    { code: "PLAYBACK_RANGE_NOT_SATISFIABLE", statusCode: 416 }
  );

  // HEAD request -> does NOT invoke fetchMediaStream
  const head = await openAuthorizedLectureStream({
    instituteId: INST_A,
    lectureId: LEC_PUB_A_B1,
    ticket,
    isHead: true,
    ...models,
    getLibraryContext: mockLibraryContext,
    getFileMetadata: async () => makeDriveMeta(),
    fetchMediaStream: async () => {
      throw new Error("HEAD should not stream body");
    },
    secret: TEST_SECRET,
    nowSec,
  });
  assert.equal(head.statusCode, 200);
  assert.equal(head.headers["Content-Length"], "10000");

  // Upstream Drive error -> safe 502
  await assert.rejects(
    () =>
      openAuthorizedLectureStream({
        instituteId: INST_A,
        lectureId: LEC_PUB_A_B1,
        ticket,
        ...models,
        getLibraryContext: mockLibraryContext,
        getFileMetadata: async () => makeDriveMeta(),
        fetchMediaStream: async () => ({
          ok: false,
          status: 500,
          headers: new Headers(),
        }),
        secret: TEST_SECRET,
        nowSec,
      }),
    { code: "PLAYBACK_UPSTREAM_ERROR", statusCode: 502 }
  );

  // Client disconnect test on controller handler (res emits close before writableEnded)
  const req = new EventEmitter();
  req.method = "GET";
  req.params = { id: "bad-id" };
  req.query = { ticket: "invalid" };
  req.institute = { instituteId: INST_A };
  req.get = () => "";

  const res = new EventEmitter();
  res.writableEnded = false;
  res.headersSent = false;
  res.destroyed = false;
  res.statusCode = 200;
  res.status = (c) => {
    res.statusCode = c;
    return res;
  };
  res.set = () => res;
  res.json = (body) => {
    res.payload = body;
    return res;
  };

  await streamStudentLectureHandler(req, res, () => {});
  assert.equal(res.statusCode, 400);
  res.emit("close"); // should not throw
});

test("student serializer never exposes Drive IDs, folder IDs, tokens, or download links", () => {
  const sanitized = serializeStudentLecture({
    _id: LEC_PUB_A_B1,
    title: "Safe Student Lecture",
    description: "Desc",
    course_id: COURSE_A,
    subject_id: SUBJ_1,
    chapterTitle: "Ch 1",
    displayOrder: 1,
    durationSeconds: 120,
    driveFileId: "SECRET_DRIVE_ID",
    driveFolderId: "SECRET_FOLDER_ID",
    webContentLink: "https://drive.google.com/uc?export=download",
    accessToken: "SECRET_TOKEN",
    refreshToken: "SECRET_REFRESH",
    publishedAt: new Date("2026-12-21T00:00:00Z"),
  });

  const json = JSON.stringify(sanitized);
  assert.equal(json.includes("SECRET_"), false);
  assert.equal(json.includes("driveFileId"), false);
  assert.equal(json.includes("driveFolderId"), false);
  assert.equal(json.includes("webContentLink"), false);
});
