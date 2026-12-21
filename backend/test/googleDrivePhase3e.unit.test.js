import assert from "node:assert/strict";
import { test } from "node:test";

import {
  EMS_IMPORTED_FILE_ROLE,
  buildImportedFileAppProperties,
  getGooglePickerConfig,
  getPickerSessionConfig,
  importSelectedGoogleDriveVideo,
  isEmsManagedImportedCopy,
} from "../src/services/googleDrive/googleDriveImport.service.js";
import { EMS_APP_IDENTIFIER } from "../src/services/googleDrive/googleDriveFolder.service.js";
import {
  DRIVE_FOLDER_MIME_TYPE,
  copyDriveFile,
} from "../src/services/googleDrive/googleDrive.service.js";
import {
  getGoogleDrivePickerToken,
  importGoogleDriveFile,
} from "../src/controllers/googleDriveFiles.controller.js";
import googleDriveFilesRoutes from "../src/routes/googleDriveFiles.routes.js";
import GoogleDriveImport from "../src/models/GoogleDriveImport.js";
import {
  authenticate,
  authorizeRoles,
} from "../src/middleware/auth.middleware.js";

const INSTITUTE_A = "507f1f77bcf86cd799439011";
const INSTITUTE_B = "507f1f77bcf86cd799439022";
const ADMIN_A = "507f1f77bcf86cd7994390aa";
const ROOT_A = "ems_root_folder_A";
const LIBRARY_A = "ems_library_folder_A";
const PERSONAL_FOLDER = "personal_docs_folder";

const createMockImportModel = (initialDocs = []) => {
  const bySource = new Map(
    initialDocs.map((d) => [`${d.instituteId}:${d.sourceFileId}`, { ...d }])
  );
  let seq = 1;

  return {
    bySource,
    findOne(filter) {
      const key = `${filter.instituteId}:${filter.sourceFileId}`;
      const doc = bySource.get(key) || null;
      const makePromise = () => {
        const p = Promise.resolve(doc ? { ...doc } : null);
        p.select = () => makePromise();
        p.lean = async () => (doc ? { ...doc } : null);
        return p;
      };
      return makePromise();
    },
    async create(doc) {
      const key = `${doc.instituteId}:${doc.sourceFileId}`;
      if (bySource.has(key)) {
        const dup = new Error("Duplicate key");
        dup.code = 11000;
        throw dup;
      }
      const saved = { _id: `imp_${seq++}`, ...doc };
      bySource.set(key, saved);
      return { ...saved };
    },
    async updateOne(filter, update) {
      for (const doc of bySource.values()) {
        if (
          String(doc._id) === String(filter._id) &&
          String(doc.instituteId) === String(filter.instituteId)
        ) {
          if (update.$set) {
            Object.assign(doc, update.$set);
          }
          return { matchedCount: 1, modifiedCount: 1 };
        }
      }
      return { matchedCount: 0, modifiedCount: 0 };
    },
  };
};

const makeLibraryContext = () => async () => ({
  accessToken: "short-lived-picker-token",
  driveRootFolderId: ROOT_A,
  lectureLibraryFolderId: LIBRARY_A,
});

const makeRes = () => ({
  statusCode: 200,
  headers: {},
  payload: null,
  set(k, v) {
    this.headers[k] = v;
    return this;
  },
  status(code) {
    this.statusCode = code;
    return this;
  },
  json(body) {
    this.payload = body;
    return this;
  },
});

test("1. missing or invalid Google Picker configuration returns 503", () => {
  const prevKey = process.env.GOOGLE_PICKER_API_KEY;
  const prevProject = process.env.GOOGLE_CLOUD_PROJECT_NUMBER;

  try {
    delete process.env.GOOGLE_PICKER_API_KEY;
    delete process.env.GOOGLE_CLOUD_PROJECT_NUMBER;
    assert.throws(() => getGooglePickerConfig(), {
      code: "GOOGLE_PICKER_NOT_CONFIGURED",
      statusCode: 503,
    });

    process.env.GOOGLE_PICKER_API_KEY = "test-browser-key";
    process.env.GOOGLE_CLOUD_PROJECT_NUMBER = "not-a-number";
    assert.throws(() => getGooglePickerConfig(), {
      code: "GOOGLE_PICKER_NOT_CONFIGURED",
      statusCode: 503,
    });

    process.env.GOOGLE_CLOUD_PROJECT_NUMBER = "123456789012";
    assert.deepEqual(getGooglePickerConfig(), {
      apiKey: "test-browser-key",
      appId: "123456789012",
    });
  } finally {
    if (prevKey === undefined) delete process.env.GOOGLE_PICKER_API_KEY;
    else process.env.GOOGLE_PICKER_API_KEY = prevKey;

    if (prevProject === undefined) delete process.env.GOOGLE_CLOUD_PROJECT_NUMBER;
    else process.env.GOOGLE_CLOUD_PROJECT_NUMBER = prevProject;
  }
});

test("2 & 3. Picker token endpoint is admin-only and never returns refresh token", async () => {
  const session = await getPickerSessionConfig({
    instituteId: INSTITUTE_A,
    pickerConfigGetter: () => ({
      apiKey: "browser-picker-key",
      appId: "123456789012",
    }),
    tokenService: async () => ({
      accessToken: "short-lived-access-token",
      expiresIn: 3599,
      expiresAt: "2026-12-21T08:00:00.000Z",
      tokenType: "Bearer",
      refreshToken: "MUST_NEVER_BE_RETURNED",
      refreshTokenCiphertext: "MUST_NEVER_BE_RETURNED",
    }),
  });

  assert.equal(session.accessToken, "short-lived-access-token");
  assert.equal(session.apiKey, "browser-picker-key");
  assert.equal(session.appId, "123456789012");
  assert.equal(Array.isArray(session.mimeTypes), true);
  assert.equal(JSON.stringify(session).includes("MUST_NEVER_BE_RETURNED"), false);
  assert.equal(session.refreshToken, undefined);

  // Admin-only route enforcement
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

  // Controller rejects client-supplied instituteId override
  const overrideRes = makeRes();
  await getGoogleDrivePickerToken(
    {
      institute: { instituteId: INSTITUTE_A },
      body: { instituteId: INSTITUTE_B },
      query: {},
    },
    overrideRes,
    () => {}
  );
  assert.equal(overrideRes.statusCode, 400);
  assert.equal(overrideRes.payload.code, "GOOGLE_DRIVE_OVERRIDE_NOT_ALLOWED");
});

test("5, 6, 7, 8, 9. import rejects invalid ID, unsupported MIME, oversized, trashed, and cross-institute files", async () => {
  const importModel = createMockImportModel();

  // Invalid file ID
  await assert.rejects(
    () =>
      importSelectedGoogleDriveVideo({
        instituteId: INSTITUTE_A,
        userId: ADMIN_A,
        fileId: "../bad",
        importModel,
        getLibraryContext: makeLibraryContext(),
      }),
    { code: "GOOGLE_DRIVE_INVALID_FILE_ID", statusCode: 400 }
  );

  // Trashed file
  await assert.rejects(
    () =>
      importSelectedGoogleDriveVideo({
        instituteId: INSTITUTE_A,
        userId: ADMIN_A,
        fileId: "trashed_1",
        importModel,
        getLibraryContext: makeLibraryContext(),
        getFileMetadata: async () => ({
          id: "trashed_1",
          name: "old.mp4",
          mimeType: "video/mp4",
          size: "1000",
          trashed: true,
        }),
      }),
    { code: "GOOGLE_DRIVE_FILE_NOT_FOUND", statusCode: 404 }
  );

  // Folder selected
  await assert.rejects(
    () =>
      importSelectedGoogleDriveVideo({
        instituteId: INSTITUTE_A,
        userId: ADMIN_A,
        fileId: "folder_1",
        importModel,
        getLibraryContext: makeLibraryContext(),
        getFileMetadata: async () => ({
          id: "folder_1",
          name: "My Videos",
          mimeType: DRIVE_FOLDER_MIME_TYPE,
          trashed: false,
        }),
      }),
    { code: "GOOGLE_DRIVE_INVALID_FILE_TYPE", statusCode: 400 }
  );

  // Unsupported MIME even with .mp4 extension
  await assert.rejects(
    () =>
      importSelectedGoogleDriveVideo({
        instituteId: INSTITUTE_A,
        userId: ADMIN_A,
        fileId: "pdf_fake_mp4",
        importModel,
        getLibraryContext: makeLibraryContext(),
        getFileMetadata: async () => ({
          id: "pdf_fake_mp4",
          name: "slides.mp4",
          mimeType: "application/pdf",
          size: "1000",
          trashed: false,
        }),
      }),
    { code: "GOOGLE_DRIVE_UNSUPPORTED_MIME_TYPE", statusCode: 400 }
  );

  // Oversized video
  await assert.rejects(
    () =>
      importSelectedGoogleDriveVideo({
        instituteId: INSTITUTE_A,
        userId: ADMIN_A,
        fileId: "huge_vid_1",
        maxSizeBytes: 5000,
        importModel,
        getLibraryContext: makeLibraryContext(),
        getFileMetadata: async () => ({
          id: "huge_vid_1",
          name: "huge.mp4",
          mimeType: "video/mp4",
          size: "9000",
          trashed: false,
        }),
      }),
    { code: "GOOGLE_DRIVE_FILE_TOO_LARGE", statusCode: 413 }
  );

  // Cross-institute EMS-managed file rejected
  await assert.rejects(
    () =>
      importSelectedGoogleDriveVideo({
        instituteId: INSTITUTE_A,
        userId: ADMIN_A,
        fileId: "inst_b_file",
        importModel,
        getLibraryContext: makeLibraryContext(),
        getFileMetadata: async () => ({
          id: "inst_b_file",
          name: "inst_b.mp4",
          mimeType: "video/mp4",
          size: "1000",
          trashed: false,
          parents: ["other_library"],
          appProperties: {
            emsManaged: "true",
            emsApp: EMS_APP_IDENTIFIER,
            emsInstituteId: INSTITUTE_B,
          },
        }),
      }),
    { code: "GOOGLE_DRIVE_FILE_FORBIDDEN", statusCode: 403 }
  );

  // Controller rejects client-supplied mimeType / sizeBytes / folderId
  const badRes = makeRes();
  await importGoogleDriveFile(
    {
      institute: { instituteId: INSTITUTE_A },
      user: { _id: ADMIN_A, role: "admin" },
      body: { fileId: "valid_1", mimeType: "video/mp4" },
      query: {},
    },
    badRes,
    () => {}
  );
  assert.equal(badRes.statusCode, 400);
  assert.equal(badRes.payload.code, "GOOGLE_DRIVE_OVERRIDE_NOT_ALLOWED");
});

test("10. already EMS-managed file inside Lecture Library is reused without copying", async () => {
  const importModel = createMockImportModel();
  let copyCalled = false;

  const existingLibraryFile = {
    id: "lib_vid_1",
    name: "Existing Lecture.mp4",
    mimeType: "video/mp4",
    size: "2048",
    parents: [LIBRARY_A],
    trashed: false,
    createdTime: "2026-12-20T00:00:00Z",
    modifiedTime: "2026-12-20T00:00:00Z",
    appProperties: {
      emsManaged: "true",
      emsApp: EMS_APP_IDENTIFIER,
      emsInstituteId: INSTITUTE_A,
      emsFolderRole: EMS_IMPORTED_FILE_ROLE,
    },
  };

  const result = await importSelectedGoogleDriveVideo({
    instituteId: INSTITUTE_A,
    userId: ADMIN_A,
    fileId: "lib_vid_1",
    maxSizeBytes: 10000,
    importModel,
    getLibraryContext: makeLibraryContext(),
    getFileMetadata: async () => existingLibraryFile,
    copyFile: async () => {
      copyCalled = true;
      throw new Error("Should not copy already-managed file");
    },
  });

  assert.equal(copyCalled, false);
  assert.equal(result.importMode, "reused_existing");
  assert.equal(result.alreadyImported, false);
  assert.equal(result.file.id, "lib_vid_1");
});

test("11, 12, 13, 14. external video is copied to EMS folder, original stays untouched, ownership validated, duplicates prevented", async () => {
  const importModel = createMockImportModel();
  const originalSource = {
    id: "personal_vid_1",
    name: "Original Lecture.mp4",
    mimeType: "video/mp4",
    size: "4096",
    parents: [PERSONAL_FOLDER],
    trashed: false,
    createdTime: "2026-12-19T00:00:00Z",
    modifiedTime: "2026-12-19T00:00:00Z",
    appProperties: {},
  };

  const driveFiles = new Map([[originalSource.id, originalSource]]);
  let copyCalls = 0;

  const copyFile = async ({ sourceFileId, name, parentId, appProperties }) => {
    copyCalls += 1;
    const copied = {
      id: "ems_copy_1",
      name,
      mimeType: originalSource.mimeType,
      size: originalSource.size,
      parents: [parentId],
      trashed: false,
      createdTime: "2026-12-21T07:00:00Z",
      modifiedTime: "2026-12-21T07:00:00Z",
      appProperties,
      webContentLink: "https://drive.google.com/uc?export=download",
    };
    driveFiles.set(copied.id, copied);
    assert.equal(sourceFileId, "personal_vid_1");
    return copied;
  };

  const first = await importSelectedGoogleDriveVideo({
    instituteId: INSTITUTE_A,
    userId: ADMIN_A,
    fileId: "personal_vid_1",
    maxSizeBytes: 10000,
    importModel,
    getLibraryContext: makeLibraryContext(),
    getFileMetadata: async ({ fileId }) => driveFiles.get(fileId) || null,
    copyFile,
  });

  assert.equal(copyCalls, 1);
  assert.equal(first.importMode, "copied");
  assert.equal(first.alreadyImported, false);
  // Returns metadata for the EMS copy, NOT the original.
  assert.equal(first.file.id, "ems_copy_1");
  assert.equal(first.file.webContentLink, undefined);

  // Verify copy ownership markers.
  const storedCopy = driveFiles.get("ems_copy_1");
  assert.equal(
    isEmsManagedImportedCopy(storedCopy, {
      instituteId: INSTITUTE_A,
      importId: first.importId,
      sourceFileId: "personal_vid_1",
      destinationFolderId: LIBRARY_A,
    }),
    true
  );

  // Original file untouched!
  assert.deepEqual(originalSource.parents, [PERSONAL_FOLDER]);
  assert.equal(originalSource.trashed, false);
  assert.deepEqual(originalSource.appProperties, {});

  // Second import of same source file reuses existing import with NO second copy!
  const second = await importSelectedGoogleDriveVideo({
    instituteId: INSTITUTE_A,
    userId: ADMIN_A,
    fileId: "personal_vid_1",
    maxSizeBytes: 10000,
    importModel,
    getLibraryContext: makeLibraryContext(),
    getFileMetadata: async ({ fileId }) => driveFiles.get(fileId) || null,
    copyFile,
  });

  assert.equal(copyCalls, 1);
  assert.equal(second.alreadyImported, true);
  assert.equal(second.importMode, "reused_existing");
  assert.equal(second.file.id, "ems_copy_1");

  // Uncertain duplicate state (missing copy on Drive) returns 409 conflict instead of recopying.
  driveFiles.delete("ems_copy_1");
  await assert.rejects(
    () =>
      importSelectedGoogleDriveVideo({
        instituteId: INSTITUTE_A,
        userId: ADMIN_A,
        fileId: "personal_vid_1",
        maxSizeBytes: 10000,
        importModel,
        getLibraryContext: makeLibraryContext(),
        getFileMetadata: async ({ fileId }) => driveFiles.get(fileId) || null,
        copyFile,
      }),
    { code: "GOOGLE_DRIVE_IMPORT_CONFLICT", statusCode: 409 }
  );
  assert.equal(copyCalls, 1);
});

test("13b. copyDriveFile calls Drive files.copy endpoint with parent and appProperties", async () => {
  let capturedUrl = "";
  let capturedBody = null;

  const copied = await copyDriveFile({
    instituteId: INSTITUTE_A,
    sourceFileId: "source_123",
    name: "Lecture Copy.mp4",
    parentId: LIBRARY_A,
    appProperties: buildImportedFileAppProperties({
      instituteId: INSTITUTE_A,
      importId: "imp-1",
      sourceFileId: "source_123",
      destinationFolderId: LIBRARY_A,
    }),
    accessToken: "mock-token",
    fetchImpl: async (url, options) => {
      capturedUrl = url;
      capturedBody = JSON.parse(options.body);
      return {
        ok: true,
        status: 200,
        async json() {
          return {
            id: "copied_456",
            name: "Lecture Copy.mp4",
            mimeType: "video/mp4",
            parents: [LIBRARY_A],
          };
        },
      };
    },
  });

  assert.equal(copied.id, "copied_456");
  assert.equal(
    capturedUrl.startsWith("https://www.googleapis.com/drive/v3/files/source_123/copy"),
    true
  );
  assert.deepEqual(capturedBody.parents, [LIBRARY_A]);
  assert.equal(capturedBody.appProperties.emsSourceFileId, "source_123");
});

test("15. disconnected Google account blocks Picker token and import", async () => {
  await assert.rejects(
    () =>
      getPickerSessionConfig({
        instituteId: INSTITUTE_A,
        pickerConfigGetter: () => ({
          apiKey: "key",
          appId: "123456789012",
        }),
        tokenService: async () => {
          const err = new Error("Not connected");
          err.name = "GoogleDriveError";
          err.code = "GOOGLE_DRIVE_NOT_CONNECTED";
          err.statusCode = 409;
          throw err;
        },
      }),
    { code: "GOOGLE_DRIVE_NOT_CONNECTED", statusCode: 409 }
  );

  await assert.rejects(
    () =>
      importSelectedGoogleDriveVideo({
        instituteId: INSTITUTE_A,
        userId: ADMIN_A,
        fileId: "valid_vid_1",
        importModel: createMockImportModel(),
        getLibraryContext: async () => {
          const err = new Error("Not connected");
          err.name = "GoogleDriveError";
          err.code = "GOOGLE_DRIVE_NOT_CONNECTED";
          err.statusCode = 409;
          throw err;
        },
      }),
    { code: "GOOGLE_DRIVE_NOT_CONNECTED", statusCode: 409 }
  );

  // Confirm clean route ordering and unique import indexes.
  const routeList = googleDriveFilesRoutes.stack
    .filter((l) => l.route)
    .map(
      (l) => `${Object.keys(l.route.methods).join(",").toUpperCase()} ${l.route.path}`
    );

  assert.ok(routeList.includes("POST /picker/token"));
  assert.ok(routeList.indexOf("POST /files/import") < routeList.indexOf("GET /files/:fileId"));
  assert.equal(GoogleDriveImport.schema.indexes().length, 3);
});
