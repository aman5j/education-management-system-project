import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import mongoose from "mongoose";

import Lecture from "../src/models/Lecture.js";
import LectureTranscodeJob from "../src/models/LectureTranscodeJob.js";
import {
  buildHlsStoragePrefix,
  signS3Request,
  validateScopedObjectKey,
} from "../src/services/hls/hlsStorage.service.js";
import {
  buildFfmpegHlsArgs,
  buildMasterPlaylist,
  planHlsRenditions,
  rewriteMasterPlaylistWithTicket,
  rewriteVariantPlaylistWithTicket,
  validateHlsAssetRouteParams,
  validateHlsPackage,
} from "../src/services/hls/hlsTranscodePlan.service.js";
import {
  claimNextTranscodeJob,
  enqueueLectureTranscodeJob,
  getLectureTranscodeStatus,
  markJobFailedOrRetry,
} from "../src/services/hls/hlsJob.service.js";
import {
  mintPlaybackTicket,
  openAuthorizedHlsAsset,
} from "../src/services/lecture/studentLecture.service.js";

const makeId = () => new mongoose.Types.ObjectId();

const makeLeanQuery = (result) => {
  const q = {
    select: () => q,
    populate: () => q,
    sort: () => q,
    lean: async () => result,
  };
  return q;
};

// ============================================================
// 1. SCHEMA & INDEXES
// ============================================================
test("schemas: Lecture hls defaults and LectureTranscodeJob prevents duplicate active jobs", () => {
  const lec = new Lecture({
    instituteId: makeId(),
    title: "HLS Test Lecture",
    course_id: makeId(),
    driveFileId: "drive_123",
    driveFolderId: "folder_123",
    driveSourceType: "upload",
    videoMeta: { mimeType: "video/mp4" },
    createdBy: makeId(),
  });
  assert.equal(lec.validateSync(), undefined);
  assert.equal(lec.hls.status, "not_started");
  assert.equal(lec.hls.storageProvider, "none");
  assert.deepEqual(lec.hls.availableRenditions, []);

  const jobIndexes = LectureTranscodeJob.schema.indexes();
  const activeUnique = jobIndexes.find(
    ([fields, opts]) =>
      opts?.unique === true &&
      fields.instituteId === 1 &&
      fields.lectureId === 1 &&
      fields.sourceDriveFileId === 1 &&
      opts?.partialFilterExpression?.status?.$in?.includes("queued")
  );
  assert.ok(activeUnique, "Expected partial unique index preventing duplicate active transcode jobs");
});

// ============================================================
// 2. RENDITION PLANNING (NEVER UPSCALES)
// ============================================================
test("planHlsRenditions generates real ladder <= source height and never upscales", () => {
  const uhd = planHlsRenditions({ sourceWidth: 1920, sourceHeight: 1080 });
  assert.deepEqual(uhd.map((r) => r.label), ["1080p", "720p", "480p", "360p"]);

  const hd = planHlsRenditions({ sourceWidth: 1280, sourceHeight: 720 });
  assert.deepEqual(hd.map((r) => r.label), ["720p", "480p", "360p"]);

  const sd = planHlsRenditions({ sourceWidth: 854, sourceHeight: 480 });
  assert.deepEqual(sd.map((r) => r.label), ["480p", "360p"]);

  const tiny = planHlsRenditions({ sourceWidth: 426, sourceHeight: 240 });
  assert.equal(tiny.length, 1);
  assert.equal(tiny[0].label, "240p");

  assert.throws(() => planHlsRenditions({ sourceWidth: 0, sourceHeight: 720 }));
});

test("buildFfmpegHlsArgs emits aligned GOP/keyframe args without shell interpolation", () => {
  const renditions = planHlsRenditions({ sourceWidth: 1280, sourceHeight: 720 });
  const args = buildFfmpegHlsArgs({
    inputPath: "/tmp/in.mp4",
    outputDir: "/tmp/out",
    renditions,
    fps: 30,
    segmentDurationSeconds: 4,
  });
  assert.ok(args.includes("libx264"));
  assert.ok(args.includes("aac"));
  assert.ok(args.includes("120")); // 30fps * 4s GOP
  assert.ok(args.includes("independent_segments"));
});

// ============================================================
// 3. PLAYLIST GENERATION, VALIDATION & TICKET REWRITING
// ============================================================
test("buildMasterPlaylist, validateHlsPackage, and ticket rewriting work cleanly", () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "ems-hls-test-"));
  try {
    const renditions = planHlsRenditions({ sourceWidth: 1280, sourceHeight: 720 });
    const masterText = buildMasterPlaylist(renditions);
    fs.writeFileSync(path.join(tmpDir, "master.m3u8"), masterText, "utf8");

    for (const r of renditions) {
      const dir = path.join(tmpDir, r.label);
      fs.mkdirSync(dir, { recursive: true });
      fs.writeFileSync(
        path.join(dir, "index.m3u8"),
        "#EXTM3U\n#EXT-X-TARGETDURATION:4\n#EXTINF:4.0,\nseg_00000.ts\n#EXTINF:4.0,\nseg_00001.ts\n#EXT-X-ENDLIST\n",
        "utf8"
      );
      fs.writeFileSync(path.join(dir, "seg_00000.ts"), Buffer.from("ts-chunk-0"));
      fs.writeFileSync(path.join(dir, "seg_00001.ts"), Buffer.from("ts-chunk-1"));
    }

    const validated = validateHlsPackage({
      outputDir: tmpDir,
      renditions,
      expectedDurationSeconds: 8,
    });
    assert.equal(validated.length, 3);
    assert.equal(validated[0].segmentCount, 2);
    assert.equal(validated[0].durationSeconds, 8);

    const rewrittenMaster = rewriteMasterPlaylistWithTicket({
      manifestText: masterText,
      lectureId: "lec123",
      ticket: "tok.sig",
    });
    assert.ok(rewrittenMaster.includes("/api/student/lectures/lec123/hls/720p/index.m3u8?ticket=tok.sig"));
    assert.ok(rewrittenMaster.includes("/api/student/lectures/lec123/hls/360p/index.m3u8?ticket=tok.sig"));

    const rewrittenVariant = rewriteVariantPlaylistWithTicket({
      manifestText: "#EXTM3U\n#EXTINF:4.0,\nseg_00000.ts\n#EXT-X-ENDLIST\n",
      lectureId: "lec123",
      rendition: "720p",
      ticket: "tok.sig",
    });
    assert.ok(rewrittenVariant.includes("/api/student/lectures/lec123/hls/720p/seg_00000.ts?ticket=tok.sig"));

    // Reject path traversal
    assert.equal(validateHlsAssetRouteParams({ rendition: "../secret", asset: "index.m3u8" }), false);
    assert.equal(validateHlsAssetRouteParams({ rendition: "720p", asset: "../seg_00000.ts" }), false);
    assert.equal(validateHlsAssetRouteParams({ rendition: "720p", asset: "seg_00000.ts" }), true);
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

// ============================================================
// 4. PRIVATE STORAGE SCOPING & SIGV4 SIGNING
// ============================================================
test("storage adapter enforces institute-scoped private keys and produces valid SigV4 headers", () => {
  const prefix = buildHlsStoragePrefix({ instituteId: "instA", lectureId: "lec1", processingVersion: 2 });
  assert.equal(prefix, "institutes/instA/lectures/lec1/hls/v2");

  assert.equal(
    validateScopedObjectKey(`${prefix}/master.m3u8`, { instituteId: "instA", lectureId: "lec1" }),
    `${prefix}/master.m3u8`
  );
  assert.throws(
    () => validateScopedObjectKey("institutes/instB/lectures/lec1/hls/v2/master.m3u8", { instituteId: "instA", lectureId: "lec1" }),
    (err) => err.statusCode === 403
  );
  assert.throws(
    () => validateScopedObjectKey(`${prefix}/../../secret`, { instituteId: "instA", lectureId: "lec1" }),
    (err) => err.statusCode === 400
  );

  const signed = signS3Request({
    config: {
      endpoint: "https://s3.us-east-1.amazonaws.com",
      region: "us-east-1",
      bucket: "ems-private-hls",
      accessKeyId: "AKIAFAKEKEY",
      secretAccessKey: "FAKESECRETKEY",
      forcePathStyle: true,
    },
    method: "GET",
    objectKey: `${prefix}/master.m3u8`,
    now: new Date("2026-01-01T00:00:00.000Z"),
  });
  assert.ok(signed.headers.Authorization.startsWith("AWS4-HMAC-SHA256 Credential=AKIAFAKEKEY/20260101/us-east-1/s3/aws4_request"));
  assert.ok(signed.url.includes("/ems-private-hls/institutes/instA/lectures/lec1/hls/v2/master.m3u8"));
});

// ============================================================
// 5. JOB QUEUE, DUPLICATE PREVENTION, RETRIES & CLEANUP
// ============================================================
test("job queue handles unconfigured storage, duplicate prevention, atomic claim, retry, and cleanup", async () => {
  const instA = makeId();
  const lecId = makeId();
  const admin = { _id: makeId(), role: "admin" };
  const student = { _id: makeId(), role: "student" };

  let lectureDoc = {
    _id: lecId,
    instituteId: instA,
    createdBy: admin._id,
    driveFileId: "drive_xyz",
    status: "Published",
    mediaStatus: "active",
    hls: { status: "not_started", processingVersion: 1 },
  };
  let jobs = [];

  const mockLectureModel = {
    findOne: () => makeLeanQuery(lectureDoc),
    updateOne: async (_filter, update) => {
      for (const [k, v] of Object.entries(update.$set || {})) {
        if (k.startsWith("hls.")) {
          lectureDoc.hls[k.slice(4)] = v;
        }
      }
    },
  };

  const mockJobModel = {
    findOne: (filter) => {
      const found = jobs.find((j) => {
        if (filter.status?.$in && !filter.status.$in.includes(j.status)) return false;
        return String(j.lectureId) === String(filter.lectureId);
      });
      return makeLeanQuery(found || null);
    },
    create: async (doc) => {
      const created = { _id: makeId(), ...doc };
      jobs.push(created);
      return created;
    },
    findOneAndUpdate: () => {
      const candidate = jobs.find((j) => j.status === "queued");
      if (!candidate) return makeLeanQuery(null);
      candidate.status = "processing";
      candidate.attempts += 1;
      return makeLeanQuery(candidate);
    },
    updateOne: async (filter, update) => {
      const target = jobs.find((j) => String(j._id) === String(filter._id));
      if (target) Object.assign(target, update.$set || {});
    },
  };

  // Students denied
  await assert.rejects(
    () =>
      getLectureTranscodeStatus({
        instituteId: instA,
        lectureId: lecId,
        user: student,
        lectureModel: mockLectureModel,
        jobModel: mockJobModel,
        storageConfigured: false,
      }),
    (err) => err.statusCode === 403
  );

  // Unconfigured storage rejects enqueue clearly with 503
  await assert.rejects(
    () =>
      enqueueLectureTranscodeJob({
        instituteId: instA,
        lectureId: lecId,
        user: admin,
        lectureModel: mockLectureModel,
        jobModel: mockJobModel,
        storageConfigured: false,
      }),
    (err) => err.code === "HLS_STORAGE_NOT_CONFIGURED" && err.statusCode === 503
  );

  // Enqueue succeeds and duplicate returns alreadyQueued
  const enq1 = await enqueueLectureTranscodeJob({
    instituteId: instA,
    lectureId: lecId,
    user: admin,
    lectureModel: mockLectureModel,
    jobModel: mockJobModel,
    storageConfigured: true,
  });
  assert.equal(enq1.alreadyQueued, false);
  assert.equal(enq1.status, "queued");

  const enq2 = await enqueueLectureTranscodeJob({
    instituteId: instA,
    lectureId: lecId,
    user: admin,
    lectureModel: mockLectureModel,
    jobModel: mockJobModel,
    storageConfigured: true,
  });
  assert.equal(enq2.alreadyQueued, true);
  assert.equal(jobs.length, 1);

  // Claim + retry backoff + terminal failure cleanup
  const claimed = await claimNextTranscodeJob({
    workerId: "w1",
    jobModel: mockJobModel,
    lectureModel: mockLectureModel,
  });
  assert.equal(claimed.status, "processing");
  assert.equal(claimed.attempts, 1);

  const retry = await markJobFailedOrRetry({
    job: claimed,
    errorCode: "TEMP_ERROR",
    errorMessage: "Transient error",
    jobModel: mockJobModel,
    lectureModel: mockLectureModel,
  });
  assert.equal(retry.terminal, false);
  assert.equal(jobs[0].status, "queued");

  jobs[0].attempts = 3; // exhaust attempts
  await markJobFailedOrRetry({
    job: jobs[0],
    errorCode: "FFMPEG_CRASH",
    errorMessage: "Invalid codec",
    jobModel: mockJobModel,
    lectureModel: mockLectureModel,
    cleanupPrefix: async () => ({ deletedCount: 2 }),
  });
  assert.equal(jobs[0].status, "failed");
  assert.equal(lectureDoc.hls.status, "failed");
});

// ============================================================
// 6. SECURE HLS MANIFEST & SEGMENT DELIVERY
// ============================================================
test("openAuthorizedHlsAsset enforces ticket, institute, admission, published status, and rewrites URIs", async () => {
  const instA = makeId();
  const instB = makeId();
  const userId = makeId();
  const studentId = makeId();
  const courseId = makeId();
  const batchId = makeId();
  const lectureId = makeId();
  const secret = "hls-playback-test-secret-1234567890";

  const { ticket } = mintPlaybackTicket({
    instituteId: instA,
    userId,
    studentId,
    lectureId,
    driveFileId: "drive_hls_1",
    secret,
  });

  const makeMocks = ({ status = "Published", admissions = [{ _id: makeId(), course_id: courseId, batch_id: batchId, status: "Active" }] } = {}) => ({
    userModel: {
      findOne: () =>
        makeLeanQuery({
          _id: userId,
          role: "student",
          status: "active",
          studentRecord: studentId,
          instituteId: instA,
        }),
    },
    studentModel: {
      findOne: () => makeLeanQuery({ _id: studentId, status: "active", instituteId: instA }),
    },
    admissionModel: { find: () => makeLeanQuery(admissions) },
    lectureModel: {
      findOne: () =>
        makeLeanQuery({
          _id: lectureId,
          instituteId: instA,
          course_id: courseId,
          batch_ids: [batchId],
          status,
          mediaStatus: "active",
          driveFileId: "drive_hls_1",
          hls: {
            status: "ready",
            sourceDriveFileId: "drive_hls_1",
            storagePrefix: `institutes/${instA}/lectures/${lectureId}/hls/v1`,
            masterManifestKey: `institutes/${instA}/lectures/${lectureId}/hls/v1/master.m3u8`,
          },
        }),
    },
    getObject: async () =>
      new Response(
        "#EXTM3U\n#EXT-X-STREAM-INF:BANDWIDTH=2328000,RESOLUTION=1280x720\n720p/index.m3u8\n",
        { status: 200, headers: { "content-type": "application/vnd.apple.mpegurl" } }
      ),
    storageConfigured: true,
    secret,
  });

  // Authorized master playlist rewritten with authenticated URLs
  const master = await openAuthorizedHlsAsset({
    instituteId: instA,
    lectureId,
    ticket,
    isMaster: true,
    ...makeMocks(),
  });
  assert.equal(master.statusCode, 200);
  assert.ok(master.textBody.includes(`/api/student/lectures/${lectureId}/hls/720p/index.m3u8?ticket=`));
  assert.equal(master.headers["Cache-Control"], "private, no-store, no-cache, must-revalidate");
  assert.equal(master.headers["Referrer-Policy"], "no-referrer");

  // Cross-institute rejected
  await assert.rejects(
    () =>
      openAuthorizedHlsAsset({
        instituteId: instB,
        lectureId,
        ticket,
        isMaster: true,
        ...makeMocks(),
      }),
    (err) => err.statusCode === 403
  );

  // Unpublished lecture rejected
  await assert.rejects(
    () =>
      openAuthorizedHlsAsset({
        instituteId: instA,
        lectureId,
        ticket,
        isMaster: true,
        ...makeMocks({ status: "Draft" }),
      }),
    (err) => err.statusCode === 404
  );

  // Revoked admission rejected
  await assert.rejects(
    () =>
      openAuthorizedHlsAsset({
        instituteId: instA,
        lectureId,
        ticket,
        isMaster: true,
        ...makeMocks({ admissions: [] }),
      }),
    (err) => err.statusCode === 403
  );

  // Path traversal rejected
  await assert.rejects(
    () =>
      openAuthorizedHlsAsset({
        instituteId: instA,
        lectureId,
        ticket,
        isMaster: false,
        rendition: "../other",
        asset: "index.m3u8",
        ...makeMocks(),
      }),
    (err) => err.statusCode === 400
  );
});
