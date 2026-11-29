
import test from "node:test";
import assert from "node:assert/strict";
import mongoose from "mongoose";

import {
  getTenantBatches,
  getTenantBatch,
  createTenantBatch,
  updateTenantBatch,
  deleteTenantBatch,
} from "../controllers/tenantBatch.controller.js";

const BATCH_ID = "6b098f3ecfef527d1a4a93b4";
const COURSE_ID = "6b098f3ecfef527d1a4a93b5";

const createResponse = () => ({
  statusCode: 200,
  body: null,
  status(code) {
    this.statusCode = code;
    return this;
  },
  json(body) {
    this.body = body;
    return this;
  },
});

const makeQuery = (value) => ({
  populate() { return this; },
  sort() { return this; },
  skip() { return this; },
  limit() { return this; },
  lean() { return this; },
  then(resolve, reject) {
    return Promise.resolve(value).then(resolve, reject);
  },
  catch(reject) {
    return Promise.resolve(value).catch(reject);
  },
});

const createBatchDocument = (overrides = {}) => ({
  _id: BATCH_ID,
  course_id: COURSE_ID,
  batch_name: "Morning Batch",
  max_seats: 30,
  available_seats: 30,
  status: "Upcoming",
  saved: false,
  deleted: false,

  async save() {
    this.saved = true;
    return this;
  },

  async deleteOne() {
    this.deleted = true;
  },

  toObject() {
    return { ...this };
  },

  ...overrides,
});

const createRequest = ({
  params = { id: BATCH_ID },
  query = {},
  body = {},
  batch = createBatchDocument(),
  course = { _id: COURSE_ID },
  duplicate = null,
  admissionCount = 0,
  assignedStudentCount = 0,
  batches = [],
} = {}) => {
  const calls = {
    batchFind: [],
    batchFindOne: [],
    batchCreate: [],
    courseFind: [],
    admissionCount: [],
    admissionAggregate: [],
  };

  const Batch = {
    find(filter) {
      calls.batchFind.push(filter);
      return makeQuery(batches);
    },

    countDocuments: async () => batches.length,

    findById(id) {
      return makeQuery(
        batch && String(batch._id) === String(id)
          ? batch
          : null
      );
    },

    findOne(filter) {
      calls.batchFindOne.push(filter);
      return makeQuery(duplicate);
    },

    async create(data) {
      calls.batchCreate.push(data);
      return createBatchDocument(data);
    },
  };

  const Course = {
    findById(id) {
      calls.courseFind.push(id);
      return makeQuery(
        course && String(course._id) === String(id)
          ? course
          : null
      );
    },
  };

  const StudentAdmission = {
    countDocuments(filter) {
      calls.admissionCount.push(filter);
      return Promise.resolve(admissionCount);
    },

    aggregate(pipeline) {
      calls.admissionAggregate.push(pipeline);

      // Single-batch count used by getTenantBatch/update/delete.
      if (pipeline.some((stage) => stage.$count)) {
        return Promise.resolve(
          assignedStudentCount
            ? [{ total: assignedStudentCount }]
            : []
        );
      }

      // Grouped batch listing aggregation used by getTenantBatches.
      if (
        pipeline.some(
          (stage) =>
            stage.$group &&
            stage.$group.assignedStudents
        )
      ) {
        return Promise.resolve(
          assignedStudentCount
            ? [{
                _id: new mongoose.Types.ObjectId(BATCH_ID),
                assignedStudents: assignedStudentCount,
              }]
            : []
        );
      }

      return Promise.resolve([]);
    },
  };

  return {
    params,
    query,
    body,
    calls,

    getTenantModel(name) {
      const models = {
        Batch,
        Course,
        StudentAdmission,
      };

      if (!models[name]) {
        throw new Error(`Unexpected tenant model: ${name}`);
      }

      return models[name];
    },
  };
};

const failNext = (error) => {
  if (error) throw error;
};

test("lists tenant batches with pagination and accurate available seats", async () => {
  const batch = createBatchDocument();

  const req = createRequest({
    batches: [batch],
    assignedStudentCount: 7,
  });

  const res = createResponse();

  await getTenantBatches(req, res, failNext);

  assert.equal(res.statusCode, 200);
  assert.equal(res.body.success, true);
  assert.equal(res.body.data.batches.length, 1);
  assert.equal(res.body.data.batches[0].available_seats, 23);

  assert.deepEqual(res.body.data.pagination, {
    page: 1,
    limit: 10,
    total: 1,
    totalPages: 1,
  });

  assert.equal(req.calls.admissionAggregate.length, 1);
});

test("applies course, status, search and pagination filters", async () => {
  const req = createRequest({
    query: {
      course_id: COURSE_ID,
      status: "Ongoing",
      search: "Morning",
      page: "2",
      limit: "5",
      sortBy: "batch_name",
      sortOrder: "asc",
    },
  });

  const res = createResponse();

  await getTenantBatches(req, res, failNext);

  assert.equal(res.statusCode, 200);
  assert.equal(req.calls.batchFind[0].course_id, COURSE_ID);
  assert.equal(req.calls.batchFind[0].status, "Ongoing");
  assert.ok(req.calls.batchFind[0].batch_name instanceof RegExp);
  assert.equal(res.body.data.pagination.page, 2);
  assert.equal(res.body.data.pagination.limit, 5);
});

test("rejects invalid course filter and batch status", async () => {
  const invalidCourse = createRequest({
    query: { course_id: "bad-id" },
  });

  const courseResponse = createResponse();

  await getTenantBatches(
    invalidCourse,
    courseResponse,
    failNext
  );

  assert.equal(courseResponse.statusCode, 400);
  assert.equal(
    courseResponse.body.errorCode,
    "INVALID_COURSE_ID"
  );

  const invalidStatus = createRequest({
    query: { status: "Pending" },
  });

  const statusResponse = createResponse();

  await getTenantBatches(
    invalidStatus,
    statusResponse,
    failNext
  );

  assert.equal(statusResponse.statusCode, 400);
  assert.equal(
    statusResponse.body.errorCode,
    "INVALID_BATCH_STATUS"
  );
});

test("returns a tenant batch with available seats calculated from admissions", async () => {
  const req = createRequest({
    assignedStudentCount: 8,
  });

  const res = createResponse();

  await getTenantBatch(req, res, failNext);

  assert.equal(res.statusCode, 200);
  assert.equal(res.body.data.available_seats, 22);
});

test("rejects invalid batch ID and returns 404 for missing batch", async () => {
  const invalid = createRequest({
    params: { id: "invalid" },
  });

  const invalidResponse = createResponse();

  await getTenantBatch(invalid, invalidResponse, failNext);

  assert.equal(invalidResponse.statusCode, 400);

  const missing = createRequest({
    batch: null,
  });

  const missingResponse = createResponse();

  await getTenantBatch(missing, missingResponse, failNext);

  assert.equal(missingResponse.statusCode, 404);
});

test("creates a batch after validating its tenant Course", async () => {
  const req = createRequest({
    body: {
      course_id: COURSE_ID,
      batch_name: "  Evening Batch  ",
      max_seats: 25,
      status: "Upcoming",
    },
  });

  const res = createResponse();

  await createTenantBatch(req, res, failNext);

  assert.equal(res.statusCode, 201);
  assert.equal(req.calls.batchCreate.length, 1);
  assert.equal(
    req.calls.batchCreate[0].batch_name,
    "Evening Batch"
  );
  assert.equal(
    req.calls.batchCreate[0].available_seats,
    25
  );
});

test("rejects invalid batch creation data and missing tenant Course", async () => {
  const invalid = createRequest({
    body: {
      course_id: COURSE_ID,
      batch_name: "A",
      max_seats: 0,
    },
  });

  const invalidResponse = createResponse();

  await createTenantBatch(invalid, invalidResponse, failNext);

  assert.equal(invalidResponse.statusCode, 400);
  assert.equal(invalid.calls.batchCreate.length, 0);

  const missingCourse = createRequest({
    course: null,
    body: {
      course_id: COURSE_ID,
      batch_name: "Morning Batch",
      max_seats: 20,
    },
  });

  const missingCourseResponse = createResponse();

  await createTenantBatch(
    missingCourse,
    missingCourseResponse,
    failNext
  );

  assert.equal(missingCourseResponse.statusCode, 404);
  assert.equal(missingCourse.calls.batchCreate.length, 0);
});

test("rejects duplicate batch names within the same course", async () => {
  const req = createRequest({
    duplicate: {
      _id: "6b098f3ecfef527d1a4a93c4",
    },
    body: {
      course_id: COURSE_ID,
      batch_name: "Morning Batch",
      max_seats: 20,
    },
  });

  const res = createResponse();

  await createTenantBatch(req, res, failNext);

  assert.equal(res.statusCode, 409);
  assert.equal(res.body.errorCode, "DUPLICATE_BATCH");
  assert.equal(req.calls.batchCreate.length, 0);
});

test("updates a batch and recalculates available seats", async () => {
  const batch = createBatchDocument();

  const req = createRequest({
    batch,
    assignedStudentCount: 5,
    admissionCount: 5,
    body: {
      course_id: COURSE_ID,
      batch_name: "Updated Morning Batch",
      max_seats: 40,
      status: "Ongoing",
    },
  });

  const res = createResponse();

  await updateTenantBatch(req, res, failNext);

  assert.equal(res.statusCode, 200);
  assert.equal(batch.batch_name, "Updated Morning Batch");
  assert.equal(batch.max_seats, 40);
  assert.equal(batch.available_seats, 35);
  assert.equal(batch.status, "Ongoing");
  assert.equal(batch.saved, true);
});

test("prevents reducing maximum seats below assigned students", async () => {
  const batch = createBatchDocument();

  const req = createRequest({
    batch,
    assignedStudentCount: 12,
    admissionCount: 12,
    body: {
      course_id: COURSE_ID,
      batch_name: "Morning Batch",
      max_seats: 10,
    },
  });

  const res = createResponse();

  await updateTenantBatch(req, res, failNext);

  assert.equal(res.statusCode, 400);
  assert.equal(
    res.body.errorCode,
    "MAX_SEATS_BELOW_ASSIGNED"
  );
  assert.equal(batch.saved, false);
});

test("prevents moving a batch that has admissions to another course", async () => {
  const batch = createBatchDocument();
  const newCourseId = "6b098f3ecfef527d1a4a93b6";

  const req = createRequest({
    batch,
    course: { _id: newCourseId },
    assignedStudentCount: 2,
    admissionCount: 3,
    body: {
      course_id: newCourseId,
      batch_name: "Morning Batch",
      max_seats: 30,
    },
  });

  const res = createResponse();

  await updateTenantBatch(req, res, failNext);

  assert.equal(res.statusCode, 400);
  assert.equal(res.body.errorCode, "BATCH_IN_USE");
  assert.equal(batch.saved, false);
});

test("prevents deleting a batch referenced by admissions", async () => {
  const batch = createBatchDocument();

  const req = createRequest({
    batch,
    admissionCount: 2,
    assignedStudentCount: 2,
  });

  const res = createResponse();

  await deleteTenantBatch(req, res, failNext);

  assert.equal(res.statusCode, 409);
  assert.equal(res.body.errorCode, "BATCH_IN_USE");
  assert.equal(batch.deleted, false);
});

test("deletes a batch when no admissions reference it", async () => {
  const batch = createBatchDocument();

  const req = createRequest({
    batch,
    admissionCount: 0,
    assignedStudentCount: 0,
  });

  const res = createResponse();

  await deleteTenantBatch(req, res, failNext);

  assert.equal(res.statusCode, 200);
  assert.equal(batch.deleted, true);
});

test("rejects invalid update and delete IDs", async () => {
  const req = createRequest({
    params: { id: "invalid-id" },
  });

  const updateResponse = createResponse();

  await updateTenantBatch(req, updateResponse, failNext);

  assert.equal(updateResponse.statusCode, 400);

  const deleteResponse = createResponse();

  await deleteTenantBatch(req, deleteResponse, failNext);

  assert.equal(deleteResponse.statusCode, 400);
});

test("uses only tenant model accessor and does not import global models", async () => {
  const fs = await import("node:fs/promises");

  const code = await fs.readFile(
    new URL(
      "../controllers/tenantBatch.controller.js",
      import.meta.url
    ),
    "utf8"
  );

  assert.match(code, /req\.getTenantModel/);

  assert.doesNotMatch(
    code,
    /from\s+["']\.\.\/models\/(Batch|Course|Student|StudentAdmission)\.js["']/
  );
});
