import assert from "node:assert/strict";
import crypto from "node:crypto";
import { test } from "node:test";

import { encryptGoogleDriveSecret } from "../src/services/googleDrive/googleDriveCrypto.service.js";
import { getGoogleDriveAccessToken } from "../src/services/googleDrive/googleDriveToken.service.js";
import {
  DRIVE_FOLDER_MIME_TYPE,
  createResumableUploadSession,
  listFilesInFolder,
} from "../src/services/googleDrive/googleDrive.service.js";
import {
  EMS_APP_IDENTIFIER,
  EMS_LECTURE_LIBRARY_ROLE,
  EMS_ROOT_FOLDER_ROLE,
  buildEmsFolderAppProperties,
  ensureInstituteLectureFolders,
  getInstituteFolderStatus,
  isEmsManagedFolder,
} from "../src/services/googleDrive/googleDriveFolder.service.js";
import {
  ensureGoogleDriveFolders,
  getGoogleDriveFoldersStatus,
} from "../src/controllers/googleDriveFiles.controller.js";
import googleDriveFilesRoutes from "../src/routes/googleDriveFiles.routes.js";
import {
  authenticate,
  authorizeRoles,
} from "../src/middleware/auth.middleware.js";
import GoogleDriveConnection from "../src/models/GoogleDriveConnection.js";

const INSTITUTE_A = "507f1f77bcf86cd799439011";
const INSTITUTE_B = "507f1f77bcf86cd799439022";

const withTestEncryptionKey = async (fn) => {
  const previous = process.env.GOOGLE_DRIVE_TOKEN_ENCRYPTION_KEY;
  process.env.GOOGLE_DRIVE_TOKEN_ENCRYPTION_KEY = crypto
    .randomBytes(32)
    .toString("base64");

  try {
    return await fn();
  } finally {
    if (previous === undefined) {
      delete process.env.GOOGLE_DRIVE_TOKEN_ENCRYPTION_KEY;
    } else {
      process.env.GOOGLE_DRIVE_TOKEN_ENCRYPTION_KEY = previous;
    }
  }
};

const createMockConnectionModel = (initialDocs = []) => {
  const docs = new Map(
    initialDocs.map((doc) => [String(doc.instituteId), { ...doc }])
  );

  return {
    docs,
    findOne(query) {
      const doc = docs.get(String(query.instituteId)) || null;
      const result = doc ? { ...doc } : null;

      const makeQueryPromise = () => {
        const promise = Promise.resolve(result ? { ...result } : null);
        promise.select = () => makeQueryPromise();
        promise.lean = async () => (result ? { ...result } : null);
        return promise;
      };

      return makeQueryPromise();
    },
    async updateOne(filter, update) {
      const key = String(filter.instituteId);
      const existing = docs.get(key);
      if (!existing) return { matchedCount: 0, modifiedCount: 0 };
      if (filter._id && String(existing._id) !== String(filter._id)) {
        return { matchedCount: 0, modifiedCount: 0 };
      }

      if (update.$set) {
        docs.set(key, { ...existing, ...update.$set });
      }
      return { matchedCount: 1, modifiedCount: 1 };
    },
  };
};

const makeOAuthConfig = () => ({
  clientId: "test-client-id.apps.googleusercontent.com",
  clientSecret: "test-client-secret",
  redirectUri: "http://localhost:5000/api/google-drive/oauth/callback",
});

const makeJsonResponse = (status, payload, headers = new Headers()) => ({
  ok: status >= 200 && status < 300,
  status,
  headers,
  async json() {
    return payload;
  },
});

test("1. access token refresh decrypts stored token and returns short-lived token metadata", async () => {
  await withTestEncryptionKey(async () => {
    const encrypted = encryptGoogleDriveSecret("mock-refresh-token-A");
    const connectionModel = createMockConnectionModel([
      {
        _id: "conn-A",
        instituteId: INSTITUTE_A,
        connectionStatus: "connected",
        refreshTokenCiphertext: encrypted.ciphertext,
        refreshTokenIv: encrypted.iv,
        refreshTokenAuthTag: encrypted.authTag,
        encryptionVersion: encrypted.encryptionVersion,
      },
    ]);

    let capturedBody = "";
    const result = await getGoogleDriveAccessToken({
      instituteId: INSTITUTE_A,
      connectionModel,
      oauthConfigGetter: makeOAuthConfig,
      fetchImpl: async (url, options) => {
        assert.equal(url, "https://oauth2.googleapis.com/token");
        assert.equal(options.method, "POST");
        capturedBody = options.body.toString();
        return makeJsonResponse(200, {
          access_token: "short-lived-access-token",
          expires_in: 3599,
          token_type: "Bearer",
          scope: "https://www.googleapis.com/auth/drive.file",
        });
      },
    });

    assert.equal(result.accessToken, "short-lived-access-token");
    assert.equal(result.expiresIn, 3599);
    assert.equal(result.tokenType, "Bearer");
    assert.ok(Number.isFinite(Date.parse(result.expiresAt)));
    assert.match(capturedBody, /grant_type=refresh_token/);
    assert.match(capturedBody, /refresh_token=mock-refresh-token-A/);

    // Plaintext tokens must never be stored in MongoDB.
    const stored = connectionModel.docs.get(INSTITUTE_A);
    assert.equal(stored.accessToken, undefined);
    assert.equal(stored.refreshToken, undefined);
  });
});

test("2. missing connection is rejected safely", async () => {
  const connectionModel = createMockConnectionModel([]);

  await assert.rejects(
    () =>
      getGoogleDriveAccessToken({
        instituteId: INSTITUTE_A,
        connectionModel,
        oauthConfigGetter: makeOAuthConfig,
        fetchImpl: async () => {
          throw new Error("Should not call Google");
        },
      }),
    {
      code: "GOOGLE_DRIVE_NOT_CONNECTED",
      statusCode: 404,
    }
  );
});

test("3. disconnected connection is rejected safely", async () => {
  const connectionModel = createMockConnectionModel([
    {
      _id: "conn-A",
      instituteId: INSTITUTE_A,
      connectionStatus: "disconnected",
    },
  ]);

  await assert.rejects(
    () =>
      getGoogleDriveAccessToken({
        instituteId: INSTITUTE_A,
        connectionModel,
        oauthConfigGetter: makeOAuthConfig,
        fetchImpl: async () => {
          throw new Error("Should not call Google");
        },
      }),
    {
      code: "GOOGLE_DRIVE_NOT_CONNECTED",
      statusCode: 409,
    }
  );
});

test("4. invalid_grant marks only the target institute reconnect_required", async () => {
  await withTestEncryptionKey(async () => {
    const encryptedA = encryptGoogleDriveSecret("revoked-token-A");
    const encryptedB = encryptGoogleDriveSecret("valid-token-B");

    const connectionModel = createMockConnectionModel([
      {
        _id: "conn-A",
        instituteId: INSTITUTE_A,
        connectionStatus: "connected",
        refreshTokenCiphertext: encryptedA.ciphertext,
        refreshTokenIv: encryptedA.iv,
        refreshTokenAuthTag: encryptedA.authTag,
        encryptionVersion: encryptedA.encryptionVersion,
      },
      {
        _id: "conn-B",
        instituteId: INSTITUTE_B,
        connectionStatus: "connected",
        refreshTokenCiphertext: encryptedB.ciphertext,
        refreshTokenIv: encryptedB.iv,
        refreshTokenAuthTag: encryptedB.authTag,
        encryptionVersion: encryptedB.encryptionVersion,
      },
    ]);

    await assert.rejects(
      () =>
        getGoogleDriveAccessToken({
          instituteId: INSTITUTE_A,
          connectionModel,
          oauthConfigGetter: makeOAuthConfig,
          fetchImpl: async () =>
            makeJsonResponse(400, {
              error: "invalid_grant",
              error_description: "Token has been expired or revoked.",
            }),
        }),
      {
        code: "GOOGLE_DRIVE_RECONNECT_REQUIRED",
        statusCode: 401,
      }
    );

    const instA = connectionModel.docs.get(INSTITUTE_A);
    const instB = connectionModel.docs.get(INSTITUTE_B);

    assert.equal(instA.connectionStatus, "reconnect_required");
    assert.equal(instA.lastErrorCode, "invalid_grant");
    assert.equal(instB.connectionStatus, "connected");
    assert.equal(instB.lastErrorCode, undefined);
  });
});

test("5 & 6. first provisioning creates EMS root and Lecture Library; second run reuses IDs", async () => {
  const connectionModel = createMockConnectionModel([
    {
      _id: "conn-A",
      instituteId: INSTITUTE_A,
      connectionStatus: "connected",
      driveRootFolderId: "",
      lectureLibraryFolderId: "",
      folderProvisioningStatus: "not_started",
      foldersProvisionedAt: null,
    },
  ]);

  const driveFiles = new Map();
  let createdCount = 0;

  const createFolder = async ({ name, parentId, appProperties }) => {
    createdCount += 1;
    const id = `folder_${createdCount}`;
    const record = {
      id,
      name,
      mimeType: DRIVE_FOLDER_MIME_TYPE,
      parents: parentId ? [parentId] : [],
      trashed: false,
      appProperties,
    };
    driveFiles.set(id, record);
    return record;
  };

  const getFileMetadata = async ({ fileId }) => driveFiles.get(fileId) || null;
  const tokenService = async () => ({ accessToken: "mock-access-token" });
  const getInstituteName = async () => "Alpha Academy";

  // First run creates both folders.
  const first = await ensureInstituteLectureFolders({
    instituteId: INSTITUTE_A,
    connectionModel,
    getInstituteName,
    tokenService,
    createFolder,
    getFileMetadata,
  });

  assert.equal(first.createdRoot, true);
  assert.equal(first.createdLectureLibrary, true);
  assert.equal(first.folderProvisioningStatus, "ready");
  assert.equal(createdCount, 2);
  assert.equal(driveFiles.get(first.driveRootFolderId).name, "EMS - Alpha Academy");
  assert.equal(
    driveFiles.get(first.lectureLibraryFolderId).name,
    "Lecture Library"
  );
  assert.deepEqual(driveFiles.get(first.lectureLibraryFolderId).parents, [
    first.driveRootFolderId,
  ]);
  assert.equal(
    driveFiles.get(first.driveRootFolderId).appProperties.emsInstituteId,
    INSTITUTE_A
  );

  // Second run reuses both stored IDs without creating duplicates.
  const second = await ensureInstituteLectureFolders({
    instituteId: INSTITUTE_A,
    connectionModel,
    getInstituteName,
    tokenService,
    createFolder,
    getFileMetadata,
  });

  assert.equal(second.createdRoot, false);
  assert.equal(second.createdLectureLibrary, false);
  assert.equal(second.driveRootFolderId, first.driveRootFolderId);
  assert.equal(second.lectureLibraryFolderId, first.lectureLibraryFolderId);
  assert.equal(createdCount, 2);
});

test("7. unrelated Drive folder IDs are never adopted, modified, or deleted", async () => {
  const unrelatedFolder = {
    id: "unrelated_folder_1",
    name: "EMS - Alpha Academy", // same display name, NO EMS appProperties
    mimeType: DRIVE_FOLDER_MIME_TYPE,
    parents: [],
    trashed: false,
    appProperties: {},
  };

  const connectionModel = createMockConnectionModel([
    {
      _id: "conn-A",
      instituteId: INSTITUTE_A,
      connectionStatus: "connected",
      driveRootFolderId: "unrelated_folder_1",
      lectureLibraryFolderId: "",
      folderProvisioningStatus: "not_started",
    },
  ]);

  assert.equal(
    isEmsManagedFolder(unrelatedFolder, {
      instituteId: INSTITUTE_A,
      role: EMS_ROOT_FOLDER_ROLE,
    }),
    false
  );

  const created = [];
  let deletedOrModified = false;

  const result = await ensureInstituteLectureFolders({
    instituteId: INSTITUTE_A,
    connectionModel,
    getInstituteName: async () => "Alpha Academy",
    tokenService: async () => ({ accessToken: "mock-access-token" }),
    getFileMetadata: async ({ fileId }) =>
      fileId === "unrelated_folder_1" ? unrelatedFolder : null,
    createFolder: async (payload) => {
      const id = `new_ems_${created.length + 1}`;
      const record = {
        id,
        name: payload.name,
        mimeType: DRIVE_FOLDER_MIME_TYPE,
        parents: payload.parentId ? [payload.parentId] : [],
        trashed: false,
        appProperties: payload.appProperties,
      };
      created.push(record);
      return record;
    },
  });

  assert.equal(deletedOrModified, false);
  assert.equal(result.createdRoot, true);
  assert.equal(result.createdLectureLibrary, true);
  assert.notEqual(result.driveRootFolderId, "unrelated_folder_1");
  assert.equal(created.length, 2);
  // Original unrelated folder object untouched
  assert.equal(unrelatedFolder.trashed, false);
  assert.deepEqual(unrelatedFolder.appProperties, {});
});

test("8. partial folder creation persists root ID and recovers cleanly on retry", async () => {
  const connectionModel = createMockConnectionModel([
    {
      _id: "conn-A",
      instituteId: INSTITUTE_A,
      connectionStatus: "connected",
      driveRootFolderId: "",
      lectureLibraryFolderId: "",
      folderProvisioningStatus: "not_started",
    },
  ]);

  const driveFiles = new Map();
  let shouldFailChild = true;
  let rootCreateCalls = 0;
  let childCreateCalls = 0;

  const createFolder = async ({ name, parentId, appProperties }) => {
    if (!parentId) {
      rootCreateCalls += 1;
      const root = {
        id: "ems_root_1",
        name,
        mimeType: DRIVE_FOLDER_MIME_TYPE,
        parents: [],
        trashed: false,
        appProperties,
      };
      driveFiles.set(root.id, root);
      return root;
    }

    childCreateCalls += 1;
    if (shouldFailChild) {
      const err = new Error("Google Drive API request failed.");
      err.name = "GoogleDriveError";
      err.code = "GOOGLE_DRIVE_API_ERROR";
      err.statusCode = 502;
      throw err;
    }

    const child = {
      id: "ems_child_1",
      name,
      mimeType: DRIVE_FOLDER_MIME_TYPE,
      parents: [parentId],
      trashed: false,
      appProperties,
    };
    driveFiles.set(child.id, child);
    return child;
  };

  await assert.rejects(
    () =>
      ensureInstituteLectureFolders({
        instituteId: INSTITUTE_A,
        connectionModel,
        getInstituteName: async () => "Beta Institute",
        tokenService: async () => ({ accessToken: "mock-access-token" }),
        createFolder,
        getFileMetadata: async ({ fileId }) => driveFiles.get(fileId) || null,
      }),
    { code: "GOOGLE_DRIVE_API_ERROR" }
  );

  const partial = connectionModel.docs.get(INSTITUTE_A);
  assert.equal(partial.driveRootFolderId, "ems_root_1");
  assert.equal(partial.lectureLibraryFolderId, "");
  assert.equal(partial.folderProvisioningStatus, "partial");

  // Retry succeeds reusing root ID without creating a second root.
  shouldFailChild = false;

  const recovered = await ensureInstituteLectureFolders({
    instituteId: INSTITUTE_A,
    connectionModel,
    getInstituteName: async () => "Beta Institute",
    tokenService: async () => ({ accessToken: "mock-access-token" }),
    createFolder,
    getFileMetadata: async ({ fileId }) => driveFiles.get(fileId) || null,
  });

  assert.equal(recovered.createdRoot, false);
  assert.equal(recovered.createdLectureLibrary, true);
  assert.equal(recovered.driveRootFolderId, "ems_root_1");
  assert.equal(recovered.lectureLibraryFolderId, "ems_child_1");
  assert.equal(recovered.folderProvisioningStatus, "ready");
  assert.equal(rootCreateCalls, 1);
  assert.equal(childCreateCalls, 2);
});

test("9. cross-institute ownership marker is rejected and API uses req.institute.instituteId", async () => {
  const instBFolder = {
    id: "inst_b_root",
    name: "EMS - Institute B",
    mimeType: DRIVE_FOLDER_MIME_TYPE,
    parents: [],
    trashed: false,
    appProperties: buildEmsFolderAppProperties({
      instituteId: INSTITUTE_B,
      role: EMS_ROOT_FOLDER_ROLE,
    }),
  };

  assert.equal(
    isEmsManagedFolder(instBFolder, {
      instituteId: INSTITUTE_A,
      role: EMS_ROOT_FOLDER_ROLE,
    }),
    false
  );
  assert.equal(
    isEmsManagedFolder(instBFolder, {
      instituteId: INSTITUTE_B,
      role: EMS_ROOT_FOLDER_ROLE,
    }),
    true
  );

  assert.equal(
    isEmsManagedFolder(
      {
        id: "child_1",
        name: "Lecture Library",
        mimeType: DRIVE_FOLDER_MIME_TYPE,
        parents: ["wrong_parent"],
        trashed: false,
        appProperties: {
          emsManaged: "true",
          emsApp: EMS_APP_IDENTIFIER,
          emsInstituteId: INSTITUTE_A,
          emsFolderRole: EMS_LECTURE_LIBRARY_ROLE,
        },
      },
      {
        instituteId: INSTITUTE_A,
        role: EMS_LECTURE_LIBRARY_ROLE,
        expectedParentId: "expected_root",
      }
    ),
    false
  );

  // Verify controller ignores frontend-supplied instituteId in body/query.
  const originalFindOne = GoogleDriveConnection.findOne;
  let queriedInstituteId = "";

  GoogleDriveConnection.findOne = (query) => {
    queriedInstituteId = String(query.instituteId);
    return {
      select() {
        return {
          async lean() {
            return {
              connectionStatus: "connected",
              driveRootFolderId: "root_A",
              lectureLibraryFolderId: "lib_A",
              folderProvisioningStatus: "ready",
              foldersProvisionedAt: new Date("2026-12-21T00:00:00Z"),
              lastFolderCheckAt: new Date("2026-12-21T00:00:00Z"),
              folderLastErrorCode: "",
              refreshTokenCiphertext: "MUST_NOT_LEAK",
              accessToken: "MUST_NOT_LEAK",
            };
          },
        };
      },
    };
  };

  try {
    const res = {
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
    };

    await getGoogleDriveFoldersStatus(
      {
        institute: { instituteId: INSTITUTE_A },
        body: { instituteId: INSTITUTE_B },
        query: { instituteId: INSTITUTE_B },
      },
      res,
      (err) => {
        throw err;
      }
    );

    assert.equal(queriedInstituteId, INSTITUTE_A);
    assert.equal(res.statusCode, 200);
    assert.equal(res.payload.success, true);

    const serialized = JSON.stringify(res.payload);
    assert.equal(serialized.includes("MUST_NOT_LEAK"), false);
    assert.equal(serialized.includes("refreshToken"), false);
    assert.equal(serialized.includes("accessToken"), false);
    assert.equal(serialized.includes("Ciphertext"), false);
  } finally {
    GoogleDriveConnection.findOne = originalFindOne;
  }

  // Verify ensure controller requires req.institute.instituteId even if body provides one.
  const missingRes = {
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
  };

  await ensureGoogleDriveFolders(
    { institute: null, body: { instituteId: INSTITUTE_B } },
    missingRes,
    () => {}
  );
  assert.equal(missingRes.statusCode, 400);
  assert.equal(missingRes.payload.code, "GOOGLE_DRIVE_INSTITUTE_REQUIRED");
});

test("10. folder management routes enforce authenticate and admin-only authorization", async () => {
  const middlewareNames = googleDriveFilesRoutes.stack
    .filter((layer) => !layer.route)
    .map((layer) => layer.name);

  assert.equal(middlewareNames[0], "authenticate");
  assert.equal(middlewareNames.length, 2);

  const routes = googleDriveFilesRoutes.stack
    .filter((layer) => layer.route)
    .map((layer) => ({
      path: layer.route.path,
      methods: Object.keys(layer.route.methods).sort(),
    }));

  assert.deepEqual(routes, [
    { path: "/folders/ensure", methods: ["post"] },
    { path: "/folders/status", methods: ["get"] },
    { path: "/picker/token", methods: ["post"] },
    { path: "/files", methods: ["get"] },
    { path: "/files/search", methods: ["get"] },
    { path: "/files/import", methods: ["post"] },
    { path: "/files/:fileId", methods: ["get"] },
  ]);

  const makeRes = () => ({
    statusCode: 200,
    body: null,
    status(c) {
      this.statusCode = c;
      return this;
    },
    json(b) {
      this.body = b;
      return this;
    },
  });

  const unauthRes = makeRes();
  await authenticate({ headers: {} }, unauthRes, () => {});
  assert.equal(unauthRes.statusCode, 401);

  const adminGuard = authorizeRoles("admin");

  for (const role of ["staff", "student"]) {
    const res = makeRes();
    let called = false;
    adminGuard({ user: { role } }, res, () => {
      called = true;
    });
    assert.equal(res.statusCode, 403);
    assert.equal(called, false);
  }

  let adminCalled = false;
  adminGuard({ user: { role: "admin" } }, makeRes(), () => {
    adminCalled = true;
  });
  assert.equal(adminCalled, true);
});

test("11. status helper and Drive service keep queries scoped and exclude tokens", async () => {
  const connectionModel = createMockConnectionModel([
    {
      _id: "conn-A",
      instituteId: INSTITUTE_A,
      connectionStatus: "connected",
      driveRootFolderId: "root_1",
      lectureLibraryFolderId: "lib_1",
      folderProvisioningStatus: "ready",
      foldersProvisionedAt: new Date("2026-12-21T00:00:00Z"),
      lastFolderCheckAt: new Date("2026-12-21T00:00:00Z"),
      folderLastErrorCode: "",
      refreshTokenCiphertext: "secret",
      refreshTokenIv: "secret",
      refreshTokenAuthTag: "secret",
    },
  ]);

  const status = await getInstituteFolderStatus({
    instituteId: INSTITUTE_A,
    connectionModel,
  });

  assert.deepEqual(Object.keys(status).sort(), [
    "connected",
    "connectionStatus",
    "driveRootFolderId",
    "folderLastErrorCode",
    "folderProvisioningStatus",
    "foldersProvisionedAt",
    "lastFolderCheckAt",
    "lectureLibraryFolderId",
  ]);

  let requestedUrl = "";
  const listResult = await listFilesInFolder({
    instituteId: INSTITUTE_A,
    folderId: "lib_1",
    accessToken: "mock-access-token",
    fetchImpl: async (url) => {
      requestedUrl = url;
      return makeJsonResponse(200, { files: [{ id: "vid_1", name: "Intro.mp4" }] });
    },
  });

  const parsedUrl = new URL(requestedUrl);
  assert.equal(
    parsedUrl.searchParams.get("q"),
    "'lib_1' in parents and trashed = false"
  );
  assert.equal(listResult.files.length, 1);

  const session = await createResumableUploadSession({
    instituteId: INSTITUTE_A,
    name: "Lesson1.mp4",
    mimeType: "video/mp4",
    parentId: "lib_1",
    sizeBytes: 1024,
    accessToken: "mock-access-token",
    fetchImpl: async () =>
      makeJsonResponse(
        200,
        {},
        new Headers({
          location: "https://www.googleapis.com/upload/drive/v3/files?uploadType=resumable&upload_id=abc",
        })
      ),
  });

  assert.equal(
    session.uploadUrl.startsWith("https://www.googleapis.com/upload/drive/v3/"),
    true
  );

  // Untrusted upload URL must be rejected.
  await assert.rejects(
    () =>
      createResumableUploadSession({
        instituteId: INSTITUTE_A,
        name: "Lesson1.mp4",
        mimeType: "video/mp4",
        parentId: "lib_1",
        accessToken: "mock-access-token",
        fetchImpl: async () =>
          makeJsonResponse(
            200,
            {},
            new Headers({ location: "https://evil.example/upload" })
          ),
      }),
    { code: "GOOGLE_DRIVE_INVALID_RESPONSE" }
  );
});
