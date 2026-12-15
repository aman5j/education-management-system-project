import assert from "node:assert/strict";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { afterEach, test } from "node:test";

import {
  deleteAlertNoticeImage,
  detectImageTypeFromBuffer,
  getCloudinaryCredentials,
  isCloudinaryConfigured,
  MAX_ALERT_NOTICE_IMAGE_SIZE,
  resetAlertNoticeStorageClient,
  setAlertNoticeStorageClient,
  uploadAlertNoticeImage,
  validateAlertNoticeImage,
} from "../src/services/alertNoticeStorage.service.js";

const makePngBuffer = (extraBytes = 16) =>
  Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    Buffer.alloc(extraBytes, 0x11),
  ]);

const makeJpegBuffer = (extraBytes = 16) =>
  Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0]), Buffer.alloc(extraBytes, 0x22)]);

const makeWebpBuffer = (extraBytes = 16) =>
  Buffer.concat([
    Buffer.from("RIFF"),
    Buffer.from([0x24, 0x00, 0x00, 0x00]),
    Buffer.from("WEBP"),
    Buffer.alloc(extraBytes, 0x33),
  ]);

const savedEnv = {
  CLOUDINARY_CLOUD_NAME: process.env.CLOUDINARY_CLOUD_NAME,
  CLOUDINARY_API_KEY: process.env.CLOUDINARY_API_KEY,
  CLOUDINARY_API_SECRET: process.env.CLOUDINARY_API_SECRET,
  CLOUDINARY_URL: process.env.CLOUDINARY_URL,
  CLOUDINARY_ALERT_NOTICE_FOLDER: process.env.CLOUDINARY_ALERT_NOTICE_FOLDER,
};

afterEach(() => {
  resetAlertNoticeStorageClient();
  for (const [key, value] of Object.entries(savedEnv)) {
    if (value === undefined) {
      delete process.env[key];
    } else {
      process.env[key] = value;
    }
  }
});

test("detectImageTypeFromBuffer identifies PNG, JPEG, and WEBP magic bytes", () => {
  assert.equal(detectImageTypeFromBuffer(makePngBuffer()), "image/png");
  assert.equal(detectImageTypeFromBuffer(makeJpegBuffer()), "image/jpeg");
  assert.equal(detectImageTypeFromBuffer(makeWebpBuffer()), "image/webp");
  assert.equal(detectImageTypeFromBuffer(Buffer.from("not-an-image")), null);
});

test("validateAlertNoticeImage accepts valid JPG/PNG/WEBP and rejects invalid MIME, spoofed content, and oversized files", () => {
  const png = makePngBuffer();
  assert.equal(validateAlertNoticeImage({ buffer: png, mimetype: "image/png" }).mimetype, "image/png");

  const jpg = makeJpegBuffer();
  assert.equal(validateAlertNoticeImage({ buffer: jpg, mimetype: "image/jpg" }).mimetype, "image/jpeg");

  const webp = makeWebpBuffer();
  assert.equal(validateAlertNoticeImage({ buffer: webp, mimetype: "image/webp" }).mimetype, "image/webp");

  assert.throws(
    () => validateAlertNoticeImage({ buffer: png, mimetype: "image/gif" }),
    { statusCode: 400 }
  );

  assert.throws(
    () => validateAlertNoticeImage({ buffer: Buffer.from("plain text"), mimetype: "image/png" }),
    { statusCode: 400 }
  );

  assert.throws(
    () => validateAlertNoticeImage({ buffer: Buffer.alloc(0), mimetype: "image/png" }),
    { statusCode: 400 }
  );

  const oversized = makePngBuffer(MAX_ALERT_NOTICE_IMAGE_SIZE + 1);
  assert.throws(
    () => validateAlertNoticeImage({ buffer: oversized, mimetype: "image/png" }),
    { statusCode: 413 }
  );
});

test("getCloudinaryCredentials reads explicit env vars and CLOUDINARY_URL without fabricating defaults", () => {
  delete process.env.CLOUDINARY_CLOUD_NAME;
  delete process.env.CLOUDINARY_API_KEY;
  delete process.env.CLOUDINARY_API_SECRET;
  delete process.env.CLOUDINARY_URL;

  assert.equal(getCloudinaryCredentials(), null);
  assert.equal(isCloudinaryConfigured(), false);

  process.env.CLOUDINARY_URL = "cloudinary://key123:secret456@demo-cloud";
  assert.deepEqual(getCloudinaryCredentials(), {
    cloudName: "demo-cloud",
    apiKey: "key123",
    apiSecret: "secret456",
  });
  assert.equal(isCloudinaryConfigured(), true);

  process.env.CLOUDINARY_CLOUD_NAME = "explicit-cloud";
  process.env.CLOUDINARY_API_KEY = "explicit-key";
  process.env.CLOUDINARY_API_SECRET = "explicit-secret";
  assert.deepEqual(getCloudinaryCredentials(), {
    cloudName: "explicit-cloud",
    apiKey: "explicit-key",
    apiSecret: "explicit-secret",
  });
});

test("uploadAlertNoticeImage fails with 503 when Cloudinary credentials are not configured", async () => {
  delete process.env.CLOUDINARY_CLOUD_NAME;
  delete process.env.CLOUDINARY_API_KEY;
  delete process.env.CLOUDINARY_API_SECRET;
  delete process.env.CLOUDINARY_URL;

  await assert.rejects(
    () =>
      uploadAlertNoticeImage({
        buffer: makePngBuffer(),
        mimetype: "image/png",
        instituteId: "inst-123",
      }),
    { statusCode: 503 }
  );
});

test("uploadAlertNoticeImage and deleteAlertNoticeImage manage cloud assets via storage client", async () => {
  const calls = { uploaded: [], destroyed: [] };
  process.env.CLOUDINARY_ALERT_NOTICE_FOLDER = "ems-test/notices";

  setAlertNoticeStorageClient({
    uploadBuffer: async ({ folder, publicId, mimetype }) => {
      const fullId = `${folder}/${publicId}`;
      calls.uploaded.push({ folder, publicId, fullId, mimetype });
      return {
        secure_url: `https://res.cloudinary.com/demo/image/upload/v1/${fullId}.png`,
        public_id: fullId,
      };
    },
    destroyPublicId: async (publicId) => {
      calls.destroyed.push(publicId);
      return { result: "ok" };
    },
  });

  const uploaded = await uploadAlertNoticeImage({
    buffer: makePngBuffer(),
    mimetype: "image/png",
    instituteId: "65f123456789abcdef012345",
  });

  assert.ok(uploaded.secureUrl.startsWith("https://res.cloudinary.com/"));
  assert.ok(uploaded.publicId.startsWith("ems-test/notices/65f123456789abcdef012345/alert-"));
  assert.equal(uploaded.storageProvider, "cloudinary");
  assert.equal(calls.uploaded.length, 1);

  const deleted = await deleteAlertNoticeImage({
    image: uploaded.secureUrl,
    imagePublicId: uploaded.publicId,
  });
  assert.deepEqual(deleted, { deleted: true, provider: "cloudinary" });
  assert.deepEqual(calls.destroyed, [uploaded.publicId]);
});

test("deleteAlertNoticeImage safely handles missing legacy local files and deletes existing legacy files", async () => {
  const missingResult = await deleteAlertNoticeImage({
    image: "/uploads/alert-notices/does-not-exist-12345.png",
  });
  assert.deepEqual(missingResult, { deleted: false, provider: "local" });

  const originalCwd = process.cwd();
  const tempRoot = await fs.mkdtemp(path.join(os.tmpdir(), "ems-alert-legacy-"));
  try {
    const legacyDir = path.join(tempRoot, "uploads", "alert-notices");
    await fs.mkdir(legacyDir, { recursive: true });
    const legacyFile = path.join(legacyDir, "legacy-alert.png");
    await fs.writeFile(legacyFile, makePngBuffer());

    process.chdir(tempRoot);
    const deletedResult = await deleteAlertNoticeImage({
      image: "/uploads/alert-notices/legacy-alert.png",
    });
    assert.deepEqual(deletedResult, { deleted: true, provider: "local" });

    await assert.rejects(() => fs.stat(legacyFile), { code: "ENOENT" });
  } finally {
    process.chdir(originalCwd);
    await fs.rm(tempRoot, { recursive: true, force: true });
  }
});
