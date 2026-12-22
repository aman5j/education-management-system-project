import test from "node:test";
import assert from "node:assert/strict";
import mongoose from "mongoose";

import {
  clearAllGoogleDriveCaches,
  getCachedDriveAccessToken,
  getCachedFolderContext,
  getCachedMediaMetadata,
  getGoogleDriveCacheSizes,
  invalidateGoogleDriveFileCache,
  invalidateGoogleDriveInstituteCache,
  setCachedDriveAccessToken,
  setCachedFolderContext,
  setCachedMediaMetadata,
} from "../src/services/googleDrive/googleDriveCache.service.js";
import { getAuthorizedLectureLibraryContext } from "../src/services/googleDrive/googleDriveFolder.service.js";
import {
  mintPlaybackTicket,
  openAuthorizedLectureStream,
} from "../src/services/lecture/studentLecture.service.js";

const makeId = () => new mongoose.Types.ObjectId();

const makeLeanQuery = (result) => {
  const q = {
    select: () => q,
    populate: () => q,
    lean: async () => result,
  };
  return q;
};

test("cache: strictly scoped per institute, enforces TTL expiry, and invalidates cleanly", () => {
  clearAllGoogleDriveCaches();
  const instA = String(makeId());
  const instB = String(makeId());
  const t0 = 1_700_000_000_000;

  setCachedDriveAccessToken(instA, { accessToken: "tok-A", expiresIn: 3600 }, t0);
  setCachedDriveAccessToken(instB, { accessToken: "tok-B", expiresIn: 3600 }, t0);
  setCachedFolderContext(instA, "rootA", "libA", { driveRootFolderId: "rootA", lectureLibraryFolderId: "libA" }, 60_000, t0);
  setCachedMediaMetadata(instA, "libA", "fileA1", { id: "fileA1", mimeType: "video/mp4" }, 45_000, t0);
  setCachedMediaMetadata(instB, "libB", "fileB1", { id: "fileB1", mimeType: "video/mp4" }, 45_000, t0);

  // Strict tenant isolation
  assert.equal(getCachedDriveAccessToken(instA, t0 + 1000).accessToken, "tok-A");
  assert.equal(getCachedDriveAccessToken(instB, t0 + 1000).accessToken, "tok-B");
  assert.equal(getCachedFolderContext(instB, "rootA", "libA", t0 + 1000), null);
  assert.equal(getCachedMediaMetadata(instB, "libA", "fileA1", t0 + 1000), null);

  // Expiry enforced
  assert.equal(getCachedMediaMetadata(instA, "libA", "fileA1", t0 + 46_000), null);
  assert.equal(getCachedFolderContext(instA, "rootA", "libA", t0 + 61_000), null);
  // Token capped at 30 minutes max
  assert.equal(getCachedDriveAccessToken(instA, t0 + 31 * 60 * 1000), null);

  // Institute invalidation clears ONLY target institute
  setCachedMediaMetadata(instA, "libA", "fileA1", { id: "fileA1" }, 45_000, t0);
  invalidateGoogleDriveInstituteCache(instA);
  assert.equal(getCachedDriveAccessToken(instA, t0 + 1000), null);
  assert.equal(getCachedMediaMetadata(instA, "libA", "fileA1", t0 + 1000), null);
  assert.equal(getCachedDriveAccessToken(instB, t0 + 1000).accessToken, "tok-B");
  assert.equal(getCachedMediaMetadata(instB, "libB", "fileB1", t0 + 1000).id, "fileB1");

  // File invalidation removes only target file
  invalidateGoogleDriveFileCache(instB, "fileB1");
  assert.equal(getCachedMediaMetadata(instB, "libB", "fileB1", t0 + 1000), null);
  assert.equal(getCachedDriveAccessToken(instB, t0 + 1000).accessToken, "tok-B");

  clearAllGoogleDriveCaches();
});

test("cache: enforces bounded max entry limit to avoid unbounded RAM growth", () => {
  clearAllGoogleDriveCaches();
  const t0 = 1_700_000_000_000;
  for (let i = 0; i < 220; i += 1) {
    setCachedDriveAccessToken(`inst-${i}`, { accessToken: `tok-${i}`, expiresIn: 3600 }, t0);
  }
  const sizes = getGoogleDriveCacheSizes();
  assert.equal(sizes.tokens, 200);
  assert.equal(getCachedDriveAccessToken("inst-0", t0 + 1000), null);
  assert.equal(getCachedDriveAccessToken("inst-219", t0 + 1000).accessToken, "tok-219");
  clearAllGoogleDriveCaches();
});

test("folder context verifies root and Lecture Library folders in parallel and caches safely", async () => {
  clearAllGoogleDriveCaches();
  const instId = makeId();
  let activeCalls = 0;
  let maxConcurrent = 0;
  let totalCalls = 0;

  const mockConnection = {
    findOne: () =>
      makeLeanQuery({
        connectionStatus: "connected",
        driveRootFolderId: "root_123",
        lectureLibraryFolderId: "lib_456",
        folderProvisioningStatus: "ready",
      }),
  };

  const mockGetMetadata = async ({ fileId }) => {
    totalCalls += 1;
    activeCalls += 1;
    maxConcurrent = Math.max(maxConcurrent, activeCalls);
    await new Promise((r) => setTimeout(r, 15));
    activeCalls -= 1;

    if (fileId === "root_123") {
      return {
        id: "root_123",
        mimeType: "application/vnd.google-apps.folder",
        trashed: false,
        appProperties: {
          emsManaged: "true",
          emsApp: "education-management-system",
          emsInstituteId: String(instId),
          emsFolderRole: "institute_root",
        },
      };
    }

    return {
      id: "lib_456",
      mimeType: "application/vnd.google-apps.folder",
      trashed: false,
      parents: ["root_123"],
      appProperties: {
        emsManaged: "true",
        emsApp: "education-management-system",
        emsInstituteId: String(instId),
        emsFolderRole: "lecture_library",
      },
    };
  };

  const ctx1 = await getAuthorizedLectureLibraryContext({
    instituteId: instId,
    connectionModel: mockConnection,
    tokenService: async () => ({ accessToken: "tok-parallel" }),
    getFileMetadata: mockGetMetadata,
    useCache: true,
  });

  assert.equal(ctx1.lectureLibraryFolderId, "lib_456");
  assert.equal(maxConcurrent, 2, "Expected root and Lecture Library checks to run in parallel");
  assert.equal(totalCalls, 2);

  // Second call hits cache without extra Google metadata requests
  const ctx2 = await getAuthorizedLectureLibraryContext({
    instituteId: instId,
    connectionModel: mockConnection,
    tokenService: async () => ({ accessToken: "tok-parallel" }),
    getFileMetadata: mockGetMetadata,
    useCache: true,
  });
  assert.equal(ctx2.lectureLibraryFolderId, "lib_456");
  assert.equal(totalCalls, 2);

  clearAllGoogleDriveCaches();
});

test("stream sets X-Accel-Buffering: no, normalizes Content-Type, and invalidates cache on upstream 404/401", async () => {
  clearAllGoogleDriveCaches();
  const instId = makeId();
  const userId = makeId();
  const studentId = makeId();
  const courseId = makeId();
  const batchId = makeId();
  const lectureId = makeId();
  const secret = "unit-test-stream-opt-secret-123456";

  const { ticket } = mintPlaybackTicket({
    instituteId: instId,
    userId,
    studentId,
    lectureId,
    driveFileId: "drive_vid_1",
    secret,
  });

  const makeModels = () => ({
    userModel: {
      findOne: () =>
        makeLeanQuery({
          _id: userId,
          role: "student",
          status: "active",
          studentRecord: studentId,
          instituteId: instId,
        }),
    },
    studentModel: {
      findOne: () =>
        makeLeanQuery({ _id: studentId, status: "active", instituteId: instId }),
    },
    admissionModel: {
      find: () =>
        makeLeanQuery([
          { _id: makeId(), course_id: courseId, batch_id: batchId, status: "Active" },
        ]),
    },
    lectureModel: {
      findOne: () =>
        makeLeanQuery({
          _id: lectureId,
          instituteId: instId,
          course_id: courseId,
          batch_ids: [batchId],
          status: "Published",
          mediaStatus: "active",
          driveFileId: "drive_vid_1",
        }),
    },
    getLibraryContext: async () => ({
      accessToken: "tok-stream",
      driveRootFolderId: "root_1",
      lectureLibraryFolderId: "lib_1",
    }),
    getFileMetadata: async () => ({
      id: "drive_vid_1",
      mimeType: "video/mp4",
      parents: ["lib_1"],
      trashed: false,
      size: "1000",
      appProperties: {
        emsManaged: "true",
        emsApp: "education-management-system",
        emsInstituteId: String(instId),
      },
    }),
  });

  const result = await openAuthorizedLectureStream({
    instituteId: instId,
    lectureId,
    ticket,
    rangeHeader: "bytes=0-99",
    secret,
    ...makeModels(),
    fetchMediaStream: async () => ({
      status: 206,
      ok: true,
      headers: new Headers({
        "content-type": "video/mp4; charset=binary",
        "content-range": "bytes 0-99/1000",
        "content-length": "100",
      }),
      body: null,
    }),
  });

  assert.equal(result.statusCode, 206);
  assert.equal(result.headers["X-Accel-Buffering"], "no");
  assert.equal(result.headers["Content-Type"], "video/mp4");
  assert.equal(result.headers["Content-Range"], "bytes 0-99/1000");
  assert.equal(result.headers["Accept-Ranges"], "bytes");

  // Upstream 404 invalidates cached media metadata
  setCachedMediaMetadata(instId, "lib_1", "drive_vid_1", { id: "drive_vid_1" });
  await assert.rejects(
    () =>
      openAuthorizedLectureStream({
        instituteId: instId,
        lectureId,
        ticket,
        secret,
        ...makeModels(),
        fetchMediaStream: async () => ({ status: 404, ok: false, headers: new Headers() }),
      }),
    (err) => err.statusCode === 404
  );
  assert.equal(getCachedMediaMetadata(instId, "lib_1", "drive_vid_1"), null);

  // Upstream 401 invalidates entire institute Drive cache
  setCachedDriveAccessToken(instId, { accessToken: "stale-tok", expiresIn: 3600 });
  await assert.rejects(
    () =>
      openAuthorizedLectureStream({
        instituteId: instId,
        lectureId,
        ticket,
        secret,
        ...makeModels(),
        fetchMediaStream: async () => ({ status: 401, ok: false, headers: new Headers() }),
      }),
    (err) => err.statusCode === 502
  );
  assert.equal(getCachedDriveAccessToken(instId), null);

  clearAllGoogleDriveCaches();
});
