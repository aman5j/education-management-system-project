import assert from "node:assert/strict";
import { test } from "node:test";

import {
  EMS_UPLOAD_FILE_ROLE,
  UPLOAD_SESSION_TTL_MS,
  buildUploadFileAppProperties,
  completeLectureVideoUpload,
  getLectureVideoUploadStatus,
  initiateLectureVideoUpload,
  isEmsManagedUploadedFile,
} from "../src/services/googleDrive/googleDriveUpload.service.js";
import {
  DEFAULT_MAX_UPLOAD_SIZE_BYTES,
  SUPPORTED_LECTURE_VIDEO_MIME_TYPES,
  assertNoClientUploadOverrides,
  getMaxUploadSizeBytes,
  validateUploadFileName,
  validateUploadMimeType,
  validateUploadSizeBytes,
} from "../src/services/googleDrive/googleDriveFileValidation.service.js";
import {
  completeUpload,
  createUploadSession,
  getUploadConfig,
  getUploadStatus,
} from "../src/controllers/googleDriveUploads.controller.js";
import googleDriveUploadsRoutes from "../src/routes/googleDriveUploads.routes.js";
import GoogleDriveUpload from "../src/models/GoogleDriveUpload.js";
import {
  authenticate,
  authorizeRoles,
} from "../src/middleware/auth.middleware.js";

const INSTITUTE_A = "507f1f77bcf86cd799439011";
const INSTITUTE_B = "507f1f77bcf86cd799439022";
const ADMIN_A = "507f1f77bcf86cd7994390aa";
const OTHER_USER = "507f1f77bcf86cd7994390bb";
const LIBRARY_A = "ems_library_folder_A";
const LIBRARY_B = "ems_library_folder_B";
const VALID_SESSION_URL =
  "https://www.googleapis.com/upload/drive/v3/files?uploadType=resumable&upload_id=session_secret_123";

const createMockUploadModel = (initialDocs = []) => {
  const byId = new Map(initialDocs.map((d) => [d.uploadId, { ...d }]));
  let seq = 1;

  const findDoc = (filter) => {
    for (const doc of byId.values()) {
      if (filter.uploadId && doc.uploadId !== filter.uploadId) continue;
      if (filter._id && String(doc._id) !== String(filter._id)) continue;
      if (
        filter.instituteId &&
        String(doc.instituteId) !== String(filter.instituteId)
      ) {
        continue;
      }
      if (filter.status && doc.status !== filter.status) continue;
      return doc;
    }
    return null;
  };

  return {
    byId,
    async create(doc) {
      const saved = {
        _id: `upload_doc_${seq++}`,
        createdAt: new Date("2026-12-21T06:00:00Z"),
        updatedAt: new Date("2026-12-21T06:00:00Z"),
        ...doc,
      };
      byId.set(saved.uploadId, saved);
      return { ...saved };
    },
    findOne(filter) {
      const doc = findDoc(filter);
      const makePromise = () => {
        const p = Promise.resolve(doc ? { ...doc } : null);
        p.select = () => makePromise();
        p.lean = async () => (doc ? { ...doc } : null);
        return p;
      };
      return makePromise();
    },
    async updateOne(filter, update) {
      const doc = findDoc(filter);
      if (!doc) {
        return { matchedCount: 0, modifiedCount: 0 };
      }
      if (update.$set) {
        Object.assign(doc, update.$set);
      }
      return { matchedCount: 1, modifiedCount: 1 };
    },
  };
};

const makeLibraryContext = (folderId = LIBRARY_A) => async () => ({
  accessToken: "short-lived-access-token",
  driveRootFolderId: "ems_root_folder_A",
  lectureLibraryFolderId: folderId,
});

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

test("1. valid upload session creation persists safe tracking record and returns short-lived uploadUrl", async () => {
  const uploadModel = createMockUploadModel();
  let capturedSessionParams = null;
  const fixedNow = Date.parse("2026-12-21T06:00:00Z");

  const result = await initiateLectureVideoUpload({
    instituteId: INSTITUTE_A,
    userId: ADMIN_A,
    fileName: "Mathematics Chapter 1.mp4",
    mimeType: "video/mp4",
    sizeBytes: 104857600,
    origin: "https://alpha.ems.example",
    uploadModel,
    getLibraryContext: makeLibraryContext(LIBRARY_A),
    createUploadSession: async (params) => {
      capturedSessionParams = params;
      return { uploadUrl: VALID_SESSION_URL };
    },
    now: () => fixedNow,
  });

  assert.equal(result.uploadUrl, VALID_SESSION_URL);
  assert.equal(result.fileName, "Mathematics Chapter 1.mp4");
  assert.equal(result.mimeType, "video/mp4");
  assert.equal(result.expectedSizeBytes, 104857600);
  assert.equal(result.destinationFolderId, LIBRARY_A);
  assert.equal(
    result.uploadExpiresAt,
    new Date(fixedNow + UPLOAD_SESSION_TTL_MS).toISOString()
  );

  // Access token must never be returned.
  assert.equal(JSON.stringify(result).includes("short-lived-access-token"), false);

  // EMS ownership appProperties must be attached to uploaded file.
  assert.equal(capturedSessionParams.parentId, LIBRARY_A);
  assert.equal(capturedSessionParams.appProperties.emsManaged, "true");
  assert.equal(capturedSessionParams.appProperties.emsInstituteId, INSTITUTE_A);
  assert.equal(capturedSessionParams.appProperties.emsFolderRole, EMS_UPLOAD_FILE_ROLE);
  assert.equal(capturedSessionParams.appProperties.emsUploadId, result.uploadId);
  assert.equal(capturedSessionParams.origin, "https://alpha.ems.example");

  // Stored record must NEVER contain session URL or OAuth tokens.
  const stored = uploadModel.byId.get(result.uploadId);
  assert.equal(stored.status, "initiated");
  assert.equal(stored.uploadUrl, undefined);
  assert.equal(stored.accessToken, undefined);
  assert.equal(stored.refreshToken, undefined);
  assert.equal(JSON.stringify(stored).includes("session_secret_123"), false);
});

test("2. invalid MIME type is rejected even when filename ends with .mp4", async () => {
  assert.throws(() => validateUploadMimeType("application/x-msdownload"), {
    code: "GOOGLE_DRIVE_UNSUPPORTED_MIME_TYPE",
    statusCode: 400,
  });
  assert.throws(() => validateUploadMimeType("application/pdf"), {
    code: "GOOGLE_DRIVE_UNSUPPORTED_MIME_TYPE",
    statusCode: 400,
  });

  await assert.rejects(
    () =>
      initiateLectureVideoUpload({
        instituteId: INSTITUTE_A,
        userId: ADMIN_A,
        fileName: "looks_like_video.mp4",
        mimeType: "text/html",
        sizeBytes: 1024,
        uploadModel: createMockUploadModel(),
        getLibraryContext: async () => {
          throw new Error("Should not hit Drive on invalid MIME");
        },
      }),
    { code: "GOOGLE_DRIVE_UNSUPPORTED_MIME_TYPE", statusCode: 400 }
  );
});

test("3 & 4. invalid file sizes and sizes above configured max are rejected", () => {
  for (const invalid of [0, -100, "1024", 12.5, NaN, Infinity, true, null]) {
    assert.throws(() => validateUploadSizeBytes(invalid, 10000), {
      code: "GOOGLE_DRIVE_INVALID_FILE_SIZE",
      statusCode: 400,
    });
  }

  assert.throws(() => validateUploadSizeBytes(10001, 10000), {
    code: "GOOGLE_DRIVE_FILE_TOO_LARGE",
    statusCode: 413,
  });

  // Verify env var parsing and safe default
  const prev = process.env.GOOGLE_DRIVE_MAX_UPLOAD_SIZE_BYTES;
  try {
    delete process.env.GOOGLE_DRIVE_MAX_UPLOAD_SIZE_BYTES;
    assert.equal(getMaxUploadSizeBytes(), DEFAULT_MAX_UPLOAD_SIZE_BYTES);

    process.env.GOOGLE_DRIVE_MAX_UPLOAD_SIZE_BYTES = "524288000";
    assert.equal(getMaxUploadSizeBytes(), 524288000);

    process.env.GOOGLE_DRIVE_MAX_UPLOAD_SIZE_BYTES = "unlimited";
    assert.throws(() => getMaxUploadSizeBytes(), {
      code: "GOOGLE_DRIVE_UPLOAD_CONFIG_INVALID",
      statusCode: 500,
    });
  } finally {
    if (prev === undefined) {
      delete process.env.GOOGLE_DRIVE_MAX_UPLOAD_SIZE_BYTES;
    } else {
      process.env.GOOGLE_DRIVE_MAX_UPLOAD_SIZE_BYTES = prev;
    }
  }
});

test("5. invalid filenames including path traversal and control chars are rejected", () => {
  for (const badName of [
    "",
    "   ",
    "../secret.mp4",
    "sub/dir/video.mp4",
    "folder\\video.mp4",
    "video\u0000.mp4",
    "a".repeat(201) + ".mp4",
  ]) {
    assert.throws(() => validateUploadFileName(badName), {
      code: "GOOGLE_DRIVE_INVALID_FILE_NAME",
      statusCode: 400,
    });
  }

  assert.equal(
    validateUploadFileName("  Physics Lecture 01.mp4  "),
    "Physics Lecture 01.mp4"
  );
});

test("6. client-supplied institute, folder, and limit overrides are rejected", async () => {
  for (const key of [
    "instituteId",
    "folderId",
    "parentId",
    "driveRootFolderId",
    "lectureLibraryFolderId",
    "destinationFolderId",
    "maxSizeBytes",
    "maxUploadSizeBytes",
  ]) {
    assert.throws(
      () => assertNoClientUploadOverrides({ [key]: "override" }, {}),
      { code: "GOOGLE_DRIVE_OVERRIDE_NOT_ALLOWED", statusCode: 400 }
    );
  }

  const res = makeRes();
  await createUploadSession(
    {
      institute: { instituteId: INSTITUTE_A },
      user: { _id: ADMIN_A, role: "admin" },
      body: {
        fileName: "video.mp4",
        mimeType: "video/mp4",
        sizeBytes: 1024,
        destinationFolderId: "unrelated_folder",
      },
      query: {},
      get: () => "",
    },
    res,
    (err) => {
      throw err;
    }
  );
  assert.equal(res.statusCode, 400);
  assert.equal(res.payload.code, "GOOGLE_DRIVE_OVERRIDE_NOT_ALLOWED");
});

test("7. disconnected Google Drive is rejected and failed session start marks record failed", async () => {
  await assert.rejects(
    () =>
      initiateLectureVideoUpload({
        instituteId: INSTITUTE_A,
        userId: ADMIN_A,
        fileName: "video.mp4",
        mimeType: "video/mp4",
        sizeBytes: 1024,
        uploadModel: createMockUploadModel(),
        getLibraryContext: async () => {
          const err = new Error("Google Drive is not currently connected.");
          err.name = "GoogleDriveError";
          err.code = "GOOGLE_DRIVE_NOT_CONNECTED";
          err.statusCode = 409;
          throw err;
        },
      }),
    { code: "GOOGLE_DRIVE_NOT_CONNECTED", statusCode: 409 }
  );

  const uploadModel = createMockUploadModel();
  await assert.rejects(
    () =>
      initiateLectureVideoUpload({
        instituteId: INSTITUTE_A,
        userId: ADMIN_A,
        fileName: "video.mp4",
        mimeType: "video/mp4",
        sizeBytes: 1024,
        uploadModel,
        getLibraryContext: makeLibraryContext(LIBRARY_A),
        createUploadSession: async () => {
          const err = new Error("Google Drive API request failed.");
          err.name = "GoogleDriveError";
          err.code = "GOOGLE_DRIVE_API_ERROR";
          err.statusCode = 502;
          throw err;
        },
      }),
    { code: "GOOGLE_DRIVE_API_ERROR", statusCode: 502 }
  );

  const [failedRecord] = Array.from(uploadModel.byId.values());
  assert.equal(failedRecord.status, "failed");
  assert.equal(failedRecord.errorCode, "GOOGLE_DRIVE_API_ERROR");
});

test("8. cross-institute upload record lookup/completion is rejected with 404", async () => {
  const uploadModel = createMockUploadModel([
    {
      _id: "u1",
      uploadId: "upload-inst-b-1234",
      instituteId: INSTITUTE_B,
      createdBy: ADMIN_A,
      originalFileName: "Secret.mp4",
      normalizedMimeType: "video/mp4",
      expectedSizeBytes: 5000,
      status: "initiated",
      destinationFolderId: LIBRARY_B,
      uploadExpiresAt: new Date(Date.now() + 60000),
    },
  ]);

  await assert.rejects(
    () =>
      completeLectureVideoUpload({
        instituteId: INSTITUTE_A,
        userId: ADMIN_A,
        uploadId: "upload-inst-b-1234",
        driveFileId: "drive_file_1",
        uploadModel,
        getLibraryContext: makeLibraryContext(LIBRARY_A),
        getFileMetadata: async () => {
          throw new Error("Should not touch Drive");
        },
      }),
    { code: "GOOGLE_DRIVE_UPLOAD_NOT_FOUND", statusCode: 404 }
  );

  await assert.rejects(
    () =>
      getLectureVideoUploadStatus({
        instituteId: INSTITUTE_A,
        userId: ADMIN_A,
        uploadId: "upload-inst-b-1234",
        uploadModel,
      }),
    { code: "GOOGLE_DRIVE_UPLOAD_NOT_FOUND", statusCode: 404 }
  );
});

test("9, 10, 11, 12, 13. completion verifies metadata, mismatches, parent, ownership, and duplicates", async () => {
  const nowMs = Date.parse("2026-12-21T06:10:00Z");
  const uploadId = "upload-valid-1234";
  const uploadModel = createMockUploadModel([
    {
      _id: "u_valid",
      uploadId,
      instituteId: INSTITUTE_A,
      createdBy: ADMIN_A,
      originalFileName: "Lesson 1.mp4",
      normalizedMimeType: "video/mp4",
      expectedSizeBytes: 4096,
      status: "initiated",
      driveFileId: "",
      destinationFolderId: LIBRARY_A,
      uploadExpiresAt: new Date(nowMs + 300000),
      completedAt: null,
      errorCode: "",
      errorMessage: "",
    },
  ]);

  const validFileMeta = {
    id: "drive_video_1",
    name: "Lesson 1.mp4",
    mimeType: "video/mp4",
    parents: [LIBRARY_A],
    trashed: false,
    size: "4096",
    createdTime: "2026-12-21T06:05:00Z",
    modifiedTime: "2026-12-21T06:05:00Z",
    webContentLink: "https://drive.google.com/uc?export=download",
    appProperties: buildUploadFileAppProperties({
      instituteId: INSTITUTE_A,
      uploadId,
      destinationFolderId: LIBRARY_A,
    }),
  };

  // Wrong parent folder -> 403
  await assert.rejects(
    () =>
      completeLectureVideoUpload({
        instituteId: INSTITUTE_A,
        userId: ADMIN_A,
        uploadId,
        driveFileId: "drive_video_1",
        uploadModel,
        getLibraryContext: makeLibraryContext(LIBRARY_A),
        getFileMetadata: async () => ({ ...validFileMeta, parents: [LIBRARY_B] }),
        now: () => nowMs,
      }),
    { code: "GOOGLE_DRIVE_FILE_FORBIDDEN", statusCode: 403 }
  );

  // Invalid EMS ownership markers -> 403
  await assert.rejects(
    () =>
      completeLectureVideoUpload({
        instituteId: INSTITUTE_A,
        userId: ADMIN_A,
        uploadId,
        driveFileId: "drive_video_1",
        uploadModel,
        getLibraryContext: makeLibraryContext(LIBRARY_A),
        getFileMetadata: async () => ({ ...validFileMeta, appProperties: {} }),
        now: () => nowMs,
      }),
    { code: "GOOGLE_DRIVE_FILE_OWNERSHIP_INVALID", statusCode: 403 }
  );

  assert.equal(
    isEmsManagedUploadedFile(
      { ...validFileMeta, appProperties: { ...validFileMeta.appProperties, emsInstituteId: INSTITUTE_B } },
      { instituteId: INSTITUTE_A, uploadId, destinationFolderId: LIBRARY_A }
    ),
    false
  );

  // MIME mismatch -> 400
  await assert.rejects(
    () =>
      completeLectureVideoUpload({
        instituteId: INSTITUTE_A,
        userId: ADMIN_A,
        uploadId,
        driveFileId: "drive_video_1",
        uploadModel,
        getLibraryContext: makeLibraryContext(LIBRARY_A),
        getFileMetadata: async () => ({ ...validFileMeta, mimeType: "video/webm" }),
        now: () => nowMs,
      }),
    { code: "GOOGLE_DRIVE_MIME_MISMATCH", statusCode: 400 }
  );

  // Size mismatch -> 400
  await assert.rejects(
    () =>
      completeLectureVideoUpload({
        instituteId: INSTITUTE_A,
        userId: ADMIN_A,
        uploadId,
        driveFileId: "drive_video_1",
        uploadModel,
        getLibraryContext: makeLibraryContext(LIBRARY_A),
        getFileMetadata: async () => ({ ...validFileMeta, size: "2048" }),
        now: () => nowMs,
      }),
    { code: "GOOGLE_DRIVE_SIZE_MISMATCH", statusCode: 400 }
  );

  // Non-admin non-owner denied -> 403
  await assert.rejects(
    () =>
      completeLectureVideoUpload({
        instituteId: INSTITUTE_A,
        userId: OTHER_USER,
        isAdmin: false,
        uploadId,
        driveFileId: "drive_video_1",
        uploadModel,
        getLibraryContext: makeLibraryContext(LIBRARY_A),
        getFileMetadata: async () => validFileMeta,
        now: () => nowMs,
      }),
    { code: "GOOGLE_DRIVE_UPLOAD_FORBIDDEN", statusCode: 403 }
  );

  // Valid completion succeeds and returns safe metadata only.
  const completed = await completeLectureVideoUpload({
    instituteId: INSTITUTE_A,
    userId: ADMIN_A,
    uploadId,
    driveFileId: "drive_video_1",
    uploadModel,
    getLibraryContext: makeLibraryContext(LIBRARY_A),
    getFileMetadata: async () => validFileMeta,
    now: () => nowMs,
  });

  assert.equal(completed.status, "completed");
  assert.equal(completed.file.id, "drive_video_1");
  assert.equal(completed.file.isSupportedVideo, true);
  assert.equal(completed.file.webContentLink, undefined);
  assert.equal(uploadModel.byId.get(uploadId).status, "completed");

  // Duplicate completion rejected -> 409
  await assert.rejects(
    () =>
      completeLectureVideoUpload({
        instituteId: INSTITUTE_A,
        userId: ADMIN_A,
        uploadId,
        driveFileId: "drive_video_1",
        uploadModel,
        getLibraryContext: makeLibraryContext(LIBRARY_A),
        getFileMetadata: async () => validFileMeta,
        now: () => nowMs,
      }),
    { code: "GOOGLE_DRIVE_UPLOAD_ALREADY_COMPLETED", statusCode: 409 }
  );
});

test("14 & 15. expired upload is rejected and status response omits session URLs and tokens", async () => {
  const nowMs = Date.parse("2026-12-21T08:00:00Z");
  const uploadId = "upload-expired-1234";
  const uploadModel = createMockUploadModel([
    {
      _id: "u_exp",
      uploadId,
      instituteId: INSTITUTE_A,
      createdBy: ADMIN_A,
      originalFileName: "Expired.mp4",
      normalizedMimeType: "video/mp4",
      expectedSizeBytes: 8192,
      status: "initiated",
      driveFileId: "",
      destinationFolderId: LIBRARY_A,
      uploadExpiresAt: new Date(nowMs - 1000),
      createdAt: new Date(nowMs - 7200000),
      completedAt: null,
      errorCode: "",
      errorMessage: "",
      uploadUrl: VALID_SESSION_URL,
      accessToken: "LEAK",
    },
  ]);

  const status = await getLectureVideoUploadStatus({
    instituteId: INSTITUTE_A,
    userId: ADMIN_A,
    uploadId,
    uploadModel,
    now: () => nowMs,
  });

  assert.equal(status.status, "expired");
  assert.equal(status.errorCode, "GOOGLE_DRIVE_UPLOAD_EXPIRED");
  assert.deepEqual(Object.keys(status).sort(), [
    "completedAt",
    "createdAt",
    "errorCode",
    "expectedSizeBytes",
    "fileName",
    "mimeType",
    "status",
    "uploadId",
  ]);
  assert.equal(JSON.stringify(status).includes("session_secret_123"), false);
  assert.equal(JSON.stringify(status).includes("LEAK"), false);

  await assert.rejects(
    () =>
      completeLectureVideoUpload({
        instituteId: INSTITUTE_A,
        userId: ADMIN_A,
        uploadId,
        driveFileId: "drive_file_1",
        uploadModel,
        getLibraryContext: makeLibraryContext(LIBRARY_A),
        getFileMetadata: async () => ({}),
        now: () => nowMs,
      }),
    { code: "GOOGLE_DRIVE_UPLOAD_EXPIRED", statusCode: 410 }
  );
});

test("16. upload routes enforce authenticate, admin-only access, and clean schema indexes", async () => {
  const middlewareNames = googleDriveUploadsRoutes.stack
    .filter((layer) => !layer.route)
    .map((layer) => layer.name);
  assert.equal(middlewareNames[0], "authenticate");

  const routeList = googleDriveUploadsRoutes.stack
    .filter((layer) => layer.route)
    .map(
      (layer) =>
        `${Object.keys(layer.route.methods).join(",").toUpperCase()} ${layer.route.path}`
    );

  assert.deepEqual(routeList, [
    "GET /uploads/config",
    "POST /uploads/session",
    "POST /uploads/:uploadId/complete",
    "GET /uploads/:uploadId",
  ]);

  const unauthRes = makeRes();
  await authenticate({ headers: {} }, unauthRes, () => {});
  assert.equal(unauthRes.statusCode, 401);

  const guard = authorizeRoles("admin");
  for (const role of ["staff", "student"]) {
    const res = makeRes();
    let passed = false;
    guard({ user: { role } }, res, () => {
      passed = true;
    });
    assert.equal(res.statusCode, 403);
    assert.equal(passed, false);
  }

  // Ensure schema defines no duplicate indexes and omits token/url fields.
  const paths = Object.keys(GoogleDriveUpload.schema.paths);
  assert.equal(paths.includes("uploadUrl"), false);
  assert.equal(paths.includes("accessToken"), false);
  assert.equal(paths.includes("refreshToken"), false);
  assert.equal(paths.includes("refreshTokenCiphertext"), false);

  const indexes = GoogleDriveUpload.schema.indexes();
  assert.equal(indexes.length, 3);

  // Ensure controllers require trusted req.institute.instituteId
  const missingInstRes = makeRes();
  await getUploadStatus(
    { institute: null, user: { _id: ADMIN_A, role: "admin" }, params: { uploadId: "upload-valid-1234" }, query: {} },
    missingInstRes,
    () => {}
  );
  assert.equal(missingInstRes.statusCode, 400);

  const missingCompleteRes = makeRes();
  await completeUpload(
    { institute: null, user: { _id: ADMIN_A, role: "admin" }, params: { uploadId: "upload-valid-1234" }, body: { driveFileId: "abc123" }, query: {} },
    missingCompleteRes,
    () => {}
  );
  assert.equal(missingCompleteRes.statusCode, 400);
});

test("17. getUploadConfig returns configured limit and MIME types and enforces session context", async () => {
  const prev = process.env.GOOGLE_DRIVE_MAX_UPLOAD_SIZE_BYTES;

  try {
    process.env.GOOGLE_DRIVE_MAX_UPLOAD_SIZE_BYTES = "524288000";

    const okRes = makeRes();
    await getUploadConfig(
      {
        institute: { instituteId: INSTITUTE_A },
        user: { _id: ADMIN_A, role: "admin" },
        query: {},
      },
      okRes,
      (err) => {
        throw err;
      }
    );

    assert.equal(okRes.statusCode, 200);
    assert.deepEqual(okRes.payload, {
      success: true,
      data: {
        maxUploadSizeBytes: 524288000,
        supportedMimeTypes: [...SUPPORTED_LECTURE_VIDEO_MIME_TYPES],
      },
    });

    // Missing trusted institute context -> 400
    const missingInstRes = makeRes();
    await getUploadConfig(
      {
        institute: null,
        user: { _id: ADMIN_A, role: "admin" },
        query: {},
      },
      missingInstRes,
      () => {}
    );
    assert.equal(missingInstRes.statusCode, 400);
    assert.equal(missingInstRes.payload.code, "GOOGLE_DRIVE_SESSION_REQUIRED");

    // Missing authenticated user -> 400
    const missingUserRes = makeRes();
    await getUploadConfig(
      {
        institute: { instituteId: INSTITUTE_A },
        user: null,
        query: {},
      },
      missingUserRes,
      () => {}
    );
    assert.equal(missingUserRes.statusCode, 400);
    assert.equal(missingUserRes.payload.code, "GOOGLE_DRIVE_SESSION_REQUIRED");

    // Client-supplied override rejected -> 400
    const overrideRes = makeRes();
    await getUploadConfig(
      {
        institute: { instituteId: INSTITUTE_A },
        user: { _id: ADMIN_A, role: "admin" },
        query: { maxUploadSizeBytes: "9999999999" },
      },
      overrideRes,
      () => {}
    );
    assert.equal(overrideRes.statusCode, 400);
    assert.equal(overrideRes.payload.code, "GOOGLE_DRIVE_OVERRIDE_NOT_ALLOWED");
  } finally {
    if (prev === undefined) {
      delete process.env.GOOGLE_DRIVE_MAX_UPLOAD_SIZE_BYTES;
    } else {
      process.env.GOOGLE_DRIVE_MAX_UPLOAD_SIZE_BYTES = prev;
    }
  }
});
