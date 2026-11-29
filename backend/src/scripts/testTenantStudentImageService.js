
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";

import {
  createTenantStudentImageService,
} from "../services/tenantStudentImage.service.js";

const A = {
  instituteId: "aaaaaaaaaaaaaaaaaaaaaaaa",
  collectionPrefix: "inst_aaaaaaaaaaaaaaaaaaaaaaaa",
};

const B = {
  instituteId: "bbbbbbbbbbbbbbbbbbbbbbbb",
  collectionPrefix: "inst_bbbbbbbbbbbbbbbbbbbbbbbb",
};

const png = Buffer.from([
  137, 80, 78, 71, 13, 10, 26, 10,
]);

const createFixture = async () => {
  const root = await fs.mkdtemp(
    path.join(os.tmpdir(), "tenant-student-image-")
  );

  const service = createTenantStudentImageService({
    storage: {
      rootDir: root,

      getTenantDirectory(context) {
        const id = String(
          context?.instituteId || ""
        ).toLowerCase();

        const prefix = String(
          context?.collectionPrefix || ""
        );

        if (
          !/^[a-f0-9]{24}$/.test(id) ||
          prefix !== `inst_${id}`
        ) {
          throw new Error("TENANT_FILE_CONTEXT_INVALID");
        }

        return path.join(root, prefix);
      },
    },
  });

  return {
    root,
    service,
    cleanup: () =>
      fs.rm(root, { recursive: true, force: true }),
  };
};

test("saves and reads a private profile image", async () => {
  const fixture = await createFixture();

  try {
    const saved = await fixture.service.saveImage(
      A,
      "profileImage",
      png,
      "image/png"
    );

    assert.match(
      saved.fileName,
      /^[0-9a-f-]+\.png$/i
    );

    const image = await fixture.service.readImage(
      A,
      "profileImage",
      saved.fileName
    );

    assert.ok(image);
    assert.equal(image.mimeType, "image/png");
    assert.equal(image.size, png.length);
  } finally {
    await fixture.cleanup();
  }
});

test("saves signature in a separate directory", async () => {
  const fixture = await createFixture();

  try {
    const profile = await fixture.service.saveImage(
      A,
      "profileImage",
      png,
      "image/png"
    );

    const signature = await fixture.service.saveImage(
      A,
      "signature",
      png,
      "image/png"
    );

    const profilePath = await fixture.service.getSafeImagePath(
      A,
      "profileImage",
      profile.fileName
    );

    const signaturePath = await fixture.service.getSafeImagePath(
      A,
      "signature",
      signature.fileName
    );

    assert.notEqual(
      profilePath.directory,
      signaturePath.directory
    );

    assert.match(profilePath.directory, /profile-images$/);
    assert.match(signaturePath.directory, /signatures$/);
  } finally {
    await fixture.cleanup();
  }
});

test("isolates files between institutes", async () => {
  const fixture = await createFixture();

  try {
    const saved = await fixture.service.saveImage(
      A,
      "profileImage",
      png,
      "image/png"
    );

    const result = await fixture.service.readImage(
      B,
      "profileImage",
      saved.fileName
    );

    assert.equal(result, null);
  } finally {
    await fixture.cleanup();
  }
});

test("rejects an invalid tenant context", async () => {
  const fixture = await createFixture();

  try {
    await assert.rejects(
      fixture.service.getStudentImageDirectory(
        {
          instituteId: A.instituteId,
          collectionPrefix: B.collectionPrefix,
        },
        "profileImage"
      ),
      /TENANT_FILE_CONTEXT_INVALID/
    );
  } finally {
    await fixture.cleanup();
  }
});

test("rejects unsupported image types", async () => {
  const fixture = await createFixture();

  try {
    await assert.rejects(
      fixture.service.saveImage(
        A,
        "profileImage",
        png,
        "application/pdf"
      ),
      /TENANT_STUDENT_IMAGE_MIME_INVALID/
    );
  } finally {
    await fixture.cleanup();
  }
});

test("rejects an invalid image category", async () => {
  const fixture = await createFixture();

  try {
    await assert.rejects(
      fixture.service.getStudentImageDirectory(
        A,
        "documents"
      ),
      /TENANT_STUDENT_IMAGE_TYPE_INVALID/
    );
  } finally {
    await fixture.cleanup();
  }
});

test("rejects path traversal filenames", async () => {
  const fixture = await createFixture();

  try {
    await assert.rejects(
      fixture.service.getSafeImagePath(
        A,
        "profileImage",
        "../secret.png"
      ),
      /TENANT_STUDENT_IMAGE_NAME_INVALID/
    );
  } finally {
    await fixture.cleanup();
  }
});

test("deletes only the requested institute image", async () => {
  const fixture = await createFixture();

  try {
    const saved = await fixture.service.saveImage(
      A,
      "profileImage",
      png,
      "image/png"
    );

    await fixture.service.deleteImage(
      A,
      "profileImage",
      saved.fileName
    );

    assert.equal(
      await fixture.service.readImage(
        A,
        "profileImage",
        saved.fileName
      ),
      null
    );
  } finally {
    await fixture.cleanup();
  }
});

test("does not allow a profile image filename in signature storage", async () => {
  const fixture = await createFixture();

  try {
    const saved = await fixture.service.saveImage(
      A,
      "profileImage",
      png,
      "image/png"
    );

    assert.equal(
      await fixture.service.readImage(
        A,
        "signature",
        saved.fileName
      ),
      null
    );
  } finally {
    await fixture.cleanup();
  }
});

test("rejects symbolic-link image files", async (t) => {
  const fixture = await createFixture();

  try {
    const directory =
      await fixture.service.getStudentImageDirectory(
        A,
        "profileImage"
      );

    const externalFile = path.join(
      fixture.root,
      "outside.png"
    );

    await fs.writeFile(externalFile, png);

    const fileName =
      "123e4567-e89b-42d3-a456-426614174000.png";

    const linkPath = path.join(directory, fileName);

    try {
      await fs.symlink(externalFile, linkPath);
    } catch (error) {
      if (
        process.platform === "win32" &&
        ["EPERM", "EACCES", "ENOSYS"].includes(error.code)
      ) {
        t.skip(
          "Windows does not permit symbolic-link creation in this environment."
        );
        return;
      }

      throw error;
    }

    await assert.rejects(
      fixture.service.readImage(
        A,
        "profileImage",
        fileName
      ),
      /TENANT_STUDENT_IMAGE_PATH_INVALID/
    );
  } finally {
    await fixture.cleanup();
  }
});
