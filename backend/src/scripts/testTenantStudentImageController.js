
import test from "node:test";
import assert from "node:assert/strict";

import mongoose from "mongoose";

import {
  createTenantStudentImageController,
} from "../controllers/tenantStudentImage.controller.js";

const STUDENT_ID = "aaaaaaaaaaaaaaaaaaaaaaaa";

const CONTEXT = {
  instituteId: "bbbbbbbbbbbbbbbbbbbbbbbb",
  collectionPrefix: "inst_bbbbbbbbbbbbbbbbbbbb",
};

const MANAGED_FILE =
  "123e4567-e89b-42d3-a456-426614174000.png";

const createResponse = () => ({
  statusCode: 200,
  body: null,
  headers: {},
  sentFile: null,

  status(code) {
    this.statusCode = code;
    return this;
  },

  json(body) {
    this.body = body;
    return this;
  },

  set(headers) {
    this.headers = headers;
    return this;
  },

  sendFile(filePath) {
    this.sentFile = filePath;
    return this;
  },
});

const createFixture = ({
  profileImage = "",
  signature = "",
  studentExists = true,
  imageExists = true,
} = {}) => {
  const student = {
    _id: new mongoose.Types.ObjectId(STUDENT_ID),
    profileImage,
    signature,

    async save() {
      return this;
    },
  };

  const Student = {
    async findById(id) {
      assert.equal(String(id), STUDENT_ID);
      return studentExists ? student : null;
    },
  };

  const calls = {
    saved: [],
    read: [],
    deleted: [],
  };

  const service = {
    async saveImage(context, imageType, buffer, mimeType) {
      calls.saved.push({
        context,
        imageType,
        buffer,
        mimeType,
      });

      return {
        fileName: MANAGED_FILE,
        filePath: `/private/${MANAGED_FILE}`,
        mimeType,
        fileSize: buffer.length,
      };
    },

    async readImage(context, imageType, fileName) {
        calls.read.push({ context, imageType, fileName });

        if (!imageExists) return null;

        return {
            path: `/private/${fileName}`,
            size: 8,
            mimeType: "image/png",
        };
    },

    async deleteImage(context, imageType, fileName) {
      calls.deleted.push({ context, imageType, fileName });
      return true;
    },
  };

  const controller =
    createTenantStudentImageController({ service });

  const req = {
    params: { id: STUDENT_ID },
    tenantContext: CONTEXT,
    file: {
      buffer: Buffer.from("test-image"),
      mimetype: "image/png",
    },
    getTenantModel(name) {
      assert.equal(name, "Student");
      return Student;
    },
  };

  return {
    controller,
    req,
    student,
    calls,
  };
};

const next = (error) => {
  if (error) throw error;
};

test("uploads a Student profile image", async () => {
  const fixture = createFixture();
  const res = createResponse();

  await fixture.controller.uploadProfileImage(
    fixture.req,
    res,
    next
  );

  assert.equal(res.statusCode, 200);
  assert.equal(fixture.student.profileImage, MANAGED_FILE);
  assert.equal(fixture.calls.saved.length, 1);
  assert.equal(
    fixture.calls.saved[0].imageType,
    "profileImage"
  );
  assert.equal(
    res.body.data.imageUrl,
    `/api/tenant/students/${STUDENT_ID}/profile-image`
  );
});

test("uploads a Student signature", async () => {
  const fixture = createFixture();
  const res = createResponse();

  await fixture.controller.uploadSignature(
    fixture.req,
    res,
    next
  );

  assert.equal(res.statusCode, 200);
  assert.equal(fixture.student.signature, MANAGED_FILE);
  assert.equal(fixture.calls.saved.length, 1);
  assert.equal(
    fixture.calls.saved[0].imageType,
    "signature"
  );
  assert.equal(
    res.body.data.imageUrl,
    `/api/tenant/students/${STUDENT_ID}/signature`
  );
});

test("rejects an invalid Student ID", async () => {
  const fixture = createFixture();
  fixture.req.params.id = "invalid";

  const res = createResponse();

  await fixture.controller.uploadProfileImage(
    fixture.req,
    res,
    next
  );

  assert.equal(res.statusCode, 400);
  assert.equal(res.body.code, "TENANT_STUDENT_ID_INVALID");
});

test("returns 404 when Student does not exist", async () => {
  const fixture = createFixture({ studentExists: false });
  const res = createResponse();

  await fixture.controller.uploadProfileImage(
    fixture.req,
    res,
    next
  );

  assert.equal(res.statusCode, 404);
  assert.equal(res.body.code, "TENANT_STUDENT_NOT_FOUND");
});

test("requires an uploaded image", async () => {
  const fixture = createFixture();
  fixture.req.file = undefined;

  const res = createResponse();

  await fixture.controller.uploadProfileImage(
    fixture.req,
    res,
    next
  );

  assert.equal(res.statusCode, 400);
  assert.equal(
    res.body.code,
    "TENANT_STUDENT_IMAGE_REQUIRED"
  );
});

test("reads a private Student profile image", async () => {
  const fixture = createFixture({
    profileImage: MANAGED_FILE,
  });

  const res = createResponse();

  await fixture.controller.getProfileImage(
    fixture.req,
    res,
    next
  );

  assert.equal(res.statusCode, 200);
  assert.equal(
    res.headers["Content-Type"],
    "image/png"
  );
  assert.equal(
    res.headers["Cache-Control"],
    "private, no-store"
  );
  assert.equal(
    res.sentFile,
    `/private/${MANAGED_FILE}`
  );
});

test("does not expose a legacy profile image through the private endpoint", async () => {
  const fixture = createFixture({
    profileImage: "/uploads/students/old-image.jpg",
  });

  const res = createResponse();

  await fixture.controller.getProfileImage(
    fixture.req,
    res,
    next
  );

  assert.equal(res.statusCode, 404);
  assert.equal(
    res.body.code,
    "TENANT_STUDENT_IMAGE_NOT_FOUND"
  );
  assert.equal(fixture.calls.read.length, 0);
});

test("returns 404 when the private image file is missing", async () => {
  const fixture = createFixture({
    profileImage: MANAGED_FILE,
    imageExists: false,
  });

  const res = createResponse();

  await fixture.controller.getProfileImage(
    fixture.req,
    res,
    next
  );

  assert.equal(res.statusCode, 404);
  assert.equal(
    res.body.code,
    "TENANT_STUDENT_IMAGE_NOT_FOUND"
  );
});

test("clears and deletes a managed profile image", async () => {
  const fixture = createFixture({
    profileImage: MANAGED_FILE,
  });

  const res = createResponse();

  await fixture.controller.deleteProfileImage(
    fixture.req,
    res,
    next
  );

  assert.equal(res.statusCode, 200);
  assert.equal(fixture.student.profileImage, "");
  assert.equal(fixture.calls.deleted.length, 1);
  assert.equal(
    fixture.calls.deleted[0].imageType,
    "profileImage"
  );
});

test("does not delete or clear a legacy signature", async () => {
  const legacyFile = "/uploads/students/signature.png";

  const fixture = createFixture({
    signature: legacyFile,
  });

  const res = createResponse();

  await fixture.controller.deleteSignature(
    fixture.req,
    res,
    next
  );

  assert.equal(res.statusCode, 409);
  assert.equal(
    res.body.code,
    "LEGACY_STUDENT_IMAGE_PROTECTED"
  );
  assert.equal(fixture.student.signature, legacyFile);
  assert.equal(fixture.calls.deleted.length, 0);
});

test("returns success when no profile image exists", async () => {
  const fixture = createFixture();
  const res = createResponse();

  await fixture.controller.deleteProfileImage(
    fixture.req,
    res,
    next
  );

  assert.equal(res.statusCode, 200);
  assert.equal(fixture.calls.deleted.length, 0);
});

test("rejects missing tenant model accessor", async () => {
  const fixture = createFixture();
  fixture.req.getTenantModel = undefined;

  const res = createResponse();

  await fixture.controller.getProfileImage(
    fixture.req,
    res,
    next
  );

  assert.equal(res.statusCode, 503);
  assert.equal(
    res.body.code,
    "TENANT_MODEL_ACCESSOR_UNAVAILABLE"
  );
});

test("rejects missing tenant model accessor when deleting an image", async () => {
  const fixture = createFixture({
    profileImage: MANAGED_FILE,
  });

  fixture.req.getTenantModel = undefined;

  const res = createResponse();

  await fixture.controller.deleteProfileImage(
    fixture.req,
    res,
    next
  );

  assert.equal(res.statusCode, 503);
  assert.equal(
    res.body.code,
    "TENANT_MODEL_ACCESSOR_UNAVAILABLE"
  );

  // The database image reference must remain unchanged.
  assert.equal(fixture.student.profileImage, MANAGED_FILE);

  // No image file should be deleted.
  assert.equal(fixture.calls.deleted.length, 0);
});

test("rejects missing tenant context", async () => {
  const fixture = createFixture();
  fixture.req.tenantContext = undefined;

  const res = createResponse();

  await fixture.controller.uploadProfileImage(
    fixture.req,
    res,
    next
  );

  assert.equal(res.statusCode, 503);
  assert.equal(
    res.body.code,
    "TENANT_CONTEXT_UNAVAILABLE"
  );
});
