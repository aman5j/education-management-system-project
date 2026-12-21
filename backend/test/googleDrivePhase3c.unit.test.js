import assert from "node:assert/strict";
import { test } from "node:test";

import {
  DRIVE_FOLDER_MIME_TYPE,
  listFilesInFolder,
} from "../src/services/googleDrive/googleDrive.service.js";
import {
  EMS_LECTURE_LIBRARY_ROLE,
  EMS_ROOT_FOLDER_ROLE,
  buildEmsFolderAppProperties,
  getAuthorizedLectureLibraryContext,
  getLectureLibraryFileDetails,
  listLectureLibraryFiles,
  searchLectureLibraryFiles,
} from "../src/services/googleDrive/googleDriveFolder.service.js";
import {
  SUPPORTED_LECTURE_VIDEO_MIME_TYPES,
  assertNoClientFolderOverride,
  isSafeGoogleUrl,
  isSupportedLectureVideoMimeType,
  sanitizeDriveFileMetadata,
  validatePageSize,
  validatePageToken,
  validateSearchQuery,
} from "../src/services/googleDrive/googleDriveFileValidation.service.js";
import {
  getGoogleDriveFileDetails,
  listGoogleDriveFiles,
  searchGoogleDriveFiles,
} from "../src/controllers/googleDriveFiles.controller.js";
import googleDriveFilesRoutes from "../src/routes/googleDriveFiles.routes.js";
import {
  authenticate,
  authorizeRoles,
} from "../src/middleware/auth.middleware.js";

const INSTITUTE_A = "507f1f77bcf86cd799439011";
const INSTITUTE_B = "507f1f77bcf86cd799439022";
const ROOT_A = "ems_root_folder_A";
const LIBRARY_A = "ems_library_folder_A";
const LIBRARY_B = "ems_library_folder_B";

const createMockConnectionModel = (doc) => ({
  findOne(query) {
    const matches = doc && String(query.instituteId) === String(doc.instituteId);
    const result = matches ? { ...doc } : null;
    const makeQueryPromise = () => {
      const promise = Promise.resolve(result ? { ...result } : null);
      promise.select = () => makeQueryPromise();
      promise.lean = async () => (result ? { ...result } : null);
      return promise;
    };
    return makeQueryPromise();
  },
});

const readyConnectionA = {
  _id: "conn-A",
  instituteId: INSTITUTE_A,
  connectionStatus: "connected",
  driveRootFolderId: ROOT_A,
  lectureLibraryFolderId: LIBRARY_A,
  folderProvisioningStatus: "ready",
  refreshTokenCiphertext: "MUST_NOT_LEAK",
  refreshTokenIv: "MUST_NOT_LEAK",
  refreshTokenAuthTag: "MUST_NOT_LEAK",
};

const makeFolderMeta = ({ id, instituteId, role, parentId }) => ({
  id,
  name: role === EMS_ROOT_FOLDER_ROLE ? "EMS - Alpha" : "Lecture Library",
  mimeType: DRIVE_FOLDER_MIME_TYPE,
  parents: parentId ? [parentId] : [],
  trashed: false,
  appProperties: buildEmsFolderAppProperties({
    instituteId,
    role,
    parentFolderId: parentId || "",
  }),
});

const makeAuthorizedMetadataFetcher = (extraFiles = {}) => {
  const map = {
    [ROOT_A]: makeFolderMeta({
      id: ROOT_A,
      instituteId: INSTITUTE_A,
      role: EMS_ROOT_FOLDER_ROLE,
    }),
    [LIBRARY_A]: makeFolderMeta({
      id: LIBRARY_A,
      instituteId: INSTITUTE_A,
      role: EMS_LECTURE_LIBRARY_ROLE,
      parentId: ROOT_A,
    }),
    ...extraFiles,
  };

  return async ({ fileId }) => map[fileId] || null;
};

const mockTokenService = async () => ({ accessToken: "mock-access-token" });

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

test("1. lists files strictly inside authorized Lecture Library with safe metadata only", async () => {
  let capturedParams = null;

  const result = await listLectureLibraryFiles({
    instituteId: INSTITUTE_A,
    pageSize: 10,
    connectionModel: createMockConnectionModel(readyConnectionA),
    tokenService: mockTokenService,
    getFileMetadata: makeAuthorizedMetadataFetcher(),
    listFiles: async (params) => {
      capturedParams = params;
      return {
        files: [
          {
            id: "vid_1",
            name: "Lecture 1.mp4",
            mimeType: "video/mp4",
            parents: [LIBRARY_A],
            trashed: false,
            size: "1048576",
            createdTime: "2026-12-20T10:00:00Z",
            modifiedTime: "2026-12-20T11:00:00Z",
            webViewLink: "https://drive.google.com/file/d/vid_1/view",
            webContentLink: "https://drive.google.com/uc?id=vid_1&export=download",
            thumbnailLink: "https://lh3.googleusercontent.com/thumb1",
            appProperties: { internal: "secret" },
          },
          {
            // Should be filtered out by defense-in-depth parent check
            id: "other_1",
            name: "Other.mp4",
            mimeType: "video/mp4",
            parents: [LIBRARY_B],
            trashed: false,
          },
          {
            // Should be filtered out because trashed
            id: "trash_1",
            name: "Deleted.mp4",
            mimeType: "video/mp4",
            parents: [LIBRARY_A],
            trashed: true,
          },
          {
            // Should be filtered out because subfolder
            id: "sub_1",
            name: "Nested Folder",
            mimeType: DRIVE_FOLDER_MIME_TYPE,
            parents: [LIBRARY_A],
            trashed: false,
          },
        ],
        nextPageToken: "page-2-token",
      };
    },
  });

  assert.equal(capturedParams.folderId, LIBRARY_A);
  assert.equal(capturedParams.pageSize, 10);
  assert.equal(capturedParams.excludeFolders, true);
  assert.equal(result.folderId, LIBRARY_A);
  assert.equal(result.nextPageToken, "page-2-token");
  assert.equal(result.files.length, 1);

  const file = result.files[0];
  assert.equal(file.id, "vid_1");
  assert.equal(file.size, 1048576);
  assert.equal(file.isSupportedVideo, true);
  assert.equal(file.mediaCategory, "video");
  assert.equal(file.webViewLink, "https://drive.google.com/file/d/vid_1/view");
  assert.equal(file.thumbnailLink, "https://lh3.googleusercontent.com/thumb1");
  // Sensitive/disallowed fields must be stripped
  assert.equal(file.webContentLink, undefined);
  assert.equal(file.appProperties, undefined);
  assert.equal(file.parents, undefined);
});

test("2. pagination validates pageSize and pageToken and forwards nextPageToken", async () => {
  assert.equal(validatePageSize(undefined), 25);
  assert.equal(validatePageSize("50"), 50);
  assert.equal(validatePageSize("1"), 1);

  for (const invalid of ["0", "-5", "51", "abc", "12.5", "100"]) {
    assert.throws(() => validatePageSize(invalid), {
      code: "GOOGLE_DRIVE_INVALID_PAGE_SIZE",
      statusCode: 400,
    });
  }

  assert.equal(validatePageToken(""), "");
  assert.equal(validatePageToken("tok_abc"), "tok_abc");
  assert.throws(() => validatePageToken("a".repeat(600)), {
    code: "GOOGLE_DRIVE_INVALID_PAGE_TOKEN",
    statusCode: 400,
  });
  assert.throws(() => validatePageToken("bad\ntoken"), {
    code: "GOOGLE_DRIVE_INVALID_PAGE_TOKEN",
    statusCode: 400,
  });

  let receivedPageToken = "";
  const result = await listLectureLibraryFiles({
    instituteId: INSTITUTE_A,
    pageSize: "2",
    pageToken: "tok_page_1",
    connectionModel: createMockConnectionModel(readyConnectionA),
    tokenService: mockTokenService,
    getFileMetadata: makeAuthorizedMetadataFetcher(),
    listFiles: async (params) => {
      receivedPageToken = params.pageToken;
      return { files: [], nextPageToken: "tok_page_2" };
    },
  });

  assert.equal(receivedPageToken, "tok_page_1");
  assert.equal(result.nextPageToken, "tok_page_2");
});

test("3. empty Lecture Library folder returns empty list cleanly", async () => {
  const result = await listLectureLibraryFiles({
    instituteId: INSTITUTE_A,
    connectionModel: createMockConnectionModel(readyConnectionA),
    tokenService: mockTokenService,
    getFileMetadata: makeAuthorizedMetadataFetcher(),
    listFiles: async () => ({ files: [], nextPageToken: "" }),
  });

  assert.deepEqual(result.files, []);
  assert.equal(result.nextPageToken, "");
  assert.equal(result.folderId, LIBRARY_A);
});

test("4. search is restricted to Lecture Library and escapes query syntax", async () => {
  assert.throws(() => validateSearchQuery(""), {
    code: "GOOGLE_DRIVE_INVALID_SEARCH_QUERY",
    statusCode: 400,
  });
  assert.throws(() => validateSearchQuery("a".repeat(101)), {
    code: "GOOGLE_DRIVE_INVALID_SEARCH_QUERY",
    statusCode: 400,
  });
  assert.throws(() => validateSearchQuery("bad\u0000query"), {
    code: "GOOGLE_DRIVE_INVALID_SEARCH_QUERY",
    statusCode: 400,
  });

  let capturedDriveUrl = "";
  const rawSearch = "O'Brien \\ Chapter 1";

  const result = await searchLectureLibraryFiles({
    instituteId: INSTITUTE_A,
    query: rawSearch,
    pageSize: "10",
    connectionModel: createMockConnectionModel(readyConnectionA),
    tokenService: mockTokenService,
    getFileMetadata: makeAuthorizedMetadataFetcher(),
    listFiles: (params) =>
      listFilesInFolder({
        ...params,
        fetchImpl: async (url) => {
          capturedDriveUrl = url;
          return {
            ok: true,
            status: 200,
            async json() {
              return {
                files: [
                  {
                    id: "vid_match",
                    name: "O'Brien Chapter 1.mp4",
                    mimeType: "video/mp4",
                    parents: [LIBRARY_A],
                    trashed: false,
                  },
                ],
                nextPageToken: "",
              };
            },
          };
        },
      }),
  });

  const parsed = new URL(capturedDriveUrl);
  assert.equal(
    parsed.searchParams.get("q"),
    `'${LIBRARY_A}' in parents and trashed = false and mimeType != '${DRIVE_FOLDER_MIME_TYPE}' and name contains 'O\\'Brien \\\\ Chapter 1'`
  );
  assert.equal(result.query, rawSearch);
  assert.equal(result.files.length, 1);
  assert.equal(result.files[0].id, "vid_match");
});

test("5. invalid file ID is rejected before touching Google Drive", async () => {
  for (const badId of ["", "ab", "../etc/passwd", "id with spaces", "bad$id!"]) {
    await assert.rejects(
      () =>
        getLectureLibraryFileDetails({
          instituteId: INSTITUTE_A,
          fileId: badId,
          connectionModel: createMockConnectionModel(readyConnectionA),
          tokenService: async () => {
            throw new Error("Should not request token for invalid ID");
          },
          getFileMetadata: async () => {
            throw new Error("Should not call Drive for invalid ID");
          },
        }),
      {
        code: "GOOGLE_DRIVE_INVALID_FILE_ID",
        statusCode: 400,
      }
    );
  }
});

test("6. trashed file metadata request is rejected with 404", async () => {
  const getFileMetadata = makeAuthorizedMetadataFetcher({
    trashed_vid_1: {
      id: "trashed_vid_1",
      name: "Old Lecture.mp4",
      mimeType: "video/mp4",
      parents: [LIBRARY_A],
      trashed: true,
    },
  });

  await assert.rejects(
    () =>
      getLectureLibraryFileDetails({
        instituteId: INSTITUTE_A,
        fileId: "trashed_vid_1",
        connectionModel: createMockConnectionModel(readyConnectionA),
        tokenService: mockTokenService,
        getFileMetadata,
      }),
    {
      code: "GOOGLE_DRIVE_FILE_NOT_FOUND",
      statusCode: 404,
    }
  );
});

test("7. MIME validation identifies supported videos and flags non-video files despite .mp4 extension", async () => {
  assert.deepEqual(SUPPORTED_LECTURE_VIDEO_MIME_TYPES, [
    "video/mp4",
    "video/webm",
    "video/quicktime",
    "video/x-msvideo",
    "video/x-matroska",
  ]);

  for (const mime of SUPPORTED_LECTURE_VIDEO_MIME_TYPES) {
    assert.equal(isSupportedLectureVideoMimeType(mime), true);
  }
  assert.equal(
    isSupportedLectureVideoMimeType('video/mp4; codecs="avc1.42E01E"'),
    true
  );
  assert.equal(isSupportedLectureVideoMimeType("application/pdf"), false);
  assert.equal(isSupportedLectureVideoMimeType("image/png"), false);

  // Safe Google URL validation
  assert.equal(isSafeGoogleUrl("https://drive.google.com/file/d/123/view"), true);
  assert.equal(isSafeGoogleUrl("https://lh3.googleusercontent.com/abc"), true);
  assert.equal(isSafeGoogleUrl("http://drive.google.com/file/d/123/view"), false);
  assert.equal(isSafeGoogleUrl("https://evil.example/file"), false);

  const getFileMetadata = makeAuthorizedMetadataFetcher({
    fake_video_1: {
      id: "fake_video_1",
      name: "actually_a_pdf.mp4",
      mimeType: "application/pdf",
      parents: [LIBRARY_A],
      trashed: false,
      size: "2048",
      webContentLink: "https://drive.google.com/uc?id=fake_video_1&export=download",
    },
  });

  const file = await getLectureLibraryFileDetails({
    instituteId: INSTITUTE_A,
    fileId: "fake_video_1",
    connectionModel: createMockConnectionModel(readyConnectionA),
    tokenService: mockTokenService,
    getFileMetadata,
  });

  assert.equal(file.id, "fake_video_1");
  assert.equal(file.name, "actually_a_pdf.mp4");
  assert.equal(file.isSupportedVideo, false);
  assert.equal(file.mediaCategory, "unsupported");
  assert.equal(file.webContentLink, undefined);
  assert.equal(file.webViewLink, undefined);
});

test("8. file outside this institute's Lecture Library is rejected with 403", async () => {
  const getFileMetadata = makeAuthorizedMetadataFetcher({
    inst_b_video: {
      id: "inst_b_video",
      name: "Institute B Secret Lecture.mp4",
      mimeType: "video/mp4",
      parents: [LIBRARY_B],
      trashed: false,
    },
  });

  await assert.rejects(
    () =>
      getLectureLibraryFileDetails({
        instituteId: INSTITUTE_A,
        fileId: "inst_b_video",
        connectionModel: createMockConnectionModel(readyConnectionA),
        tokenService: mockTokenService,
        getFileMetadata,
      }),
    {
      code: "GOOGLE_DRIVE_FILE_FORBIDDEN",
      statusCode: 403,
    }
  );
});

test("9. client-supplied arbitrary folder IDs are rejected with 400", async () => {
  for (const param of [
    "folderId",
    "parentId",
    "driveRootFolderId",
    "lectureLibraryFolderId",
  ]) {
    assert.throws(
      () => assertNoClientFolderOverride({ [param]: "arbitrary_folder_id" }),
      {
        code: "GOOGLE_DRIVE_FOLDER_ID_NOT_ALLOWED",
        statusCode: 400,
      }
    );
  }

  for (const handler of [
    listGoogleDriveFiles,
    searchGoogleDriveFiles,
    getGoogleDriveFileDetails,
  ]) {
    const res = makeRes();
    await handler(
      {
        institute: { instituteId: INSTITUTE_A },
        params: { fileId: "valid_file_1" },
        query: { folderId: "unrelated_folder_999" },
      },
      res,
      (err) => {
        throw err;
      }
    );
    assert.equal(res.statusCode, 400);
    assert.equal(res.payload.code, "GOOGLE_DRIVE_FOLDER_ID_NOT_ALLOWED");
  }
});

test("10. unverified folder ownership or unprovisioned folders block file access safely", async () => {
  await assert.rejects(
    () =>
      getAuthorizedLectureLibraryContext({
        instituteId: INSTITUTE_A,
        connectionModel: createMockConnectionModel({
          ...readyConnectionA,
          folderProvisioningStatus: "partial",
        }),
        tokenService: mockTokenService,
        getFileMetadata: makeAuthorizedMetadataFetcher(),
      }),
    {
      code: "GOOGLE_DRIVE_FOLDERS_NOT_READY",
      statusCode: 409,
    }
  );

  // Tampered/wrong-institute appProperties on Lecture Library folder
  await assert.rejects(
    () =>
      getAuthorizedLectureLibraryContext({
        instituteId: INSTITUTE_A,
        connectionModel: createMockConnectionModel(readyConnectionA),
        tokenService: mockTokenService,
        getFileMetadata: async ({ fileId }) => {
          if (fileId === ROOT_A) {
            return makeFolderMeta({
              id: ROOT_A,
              instituteId: INSTITUTE_A,
              role: EMS_ROOT_FOLDER_ROLE,
            });
          }
          return makeFolderMeta({
            id: LIBRARY_A,
            instituteId: INSTITUTE_B, // wrong institute!
            role: EMS_LECTURE_LIBRARY_ROLE,
            parentId: ROOT_A,
          });
        },
      }),
    {
      code: "GOOGLE_DRIVE_FOLDER_VERIFICATION_FAILED",
      statusCode: 409,
    }
  );
});

test("11. sanitizeDriveFileMetadata never leaks tokens, credentials, or raw fields", () => {
  const sanitized = sanitizeDriveFileMetadata(
    {
      id: "vid_safe_1",
      name: "Demo.webm",
      mimeType: "video/webm",
      size: "512",
      createdTime: "2026-12-20T00:00:00Z",
      modifiedTime: "2026-12-20T00:00:00Z",
      webContentLink: "https://drive.google.com/uc?export=download&id=vid_safe_1",
      accessToken: "LEAK",
      refreshToken: "LEAK",
      refreshTokenCiphertext: "LEAK",
    },
    { includeLinks: true }
  );

  const json = JSON.stringify(sanitized);
  assert.equal(json.includes("LEAK"), false);
  assert.equal(json.includes("webContentLink"), false);
  assert.equal(json.includes("export=download"), false);
  assert.equal(sanitized.isSupportedVideo, true);
  assert.equal(sanitized.mediaCategory, "video");
});

test("12. routes enforce authenticate, admin-only access, and /files/search before /files/:fileId", async () => {
  const middlewareNames = googleDriveFilesRoutes.stack
    .filter((layer) => !layer.route)
    .map((layer) => layer.name);

  assert.equal(middlewareNames[0], "authenticate");

  const routePaths = googleDriveFilesRoutes.stack
    .filter((layer) => layer.route)
    .map((layer) => `${Object.keys(layer.route.methods).join(",").toUpperCase()} ${layer.route.path}`);

  assert.deepEqual(routePaths, [
    "POST /folders/ensure",
    "GET /folders/status",
    "POST /picker/token",
    "GET /files",
    "GET /files/search",
    "POST /files/import",
    "GET /files/:fileId",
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

  let adminPassed = false;
  guard({ user: { role: "admin" } }, makeRes(), () => {
    adminPassed = true;
  });
  assert.equal(adminPassed, true);
});
