
import test from "node:test";
import assert from "node:assert/strict";

import app from "../app.js";

import tenantBatchRoutes from "../routes/tenantBatch.routes.js";
import tenantCourseRoutes from "../routes/tenantCourse.routes.js";
import tenantSubjectRoutes from "../routes/tenantSubject.routes.js";
import tenantStudentDocumentRoutes from "../routes/tenantStudentDocument.routes.js";

import legacyBatchRoutes from "../routes/batch.routes.js";

const stack = app.router.stack;

const getMountIndex = (router) =>
  stack.findIndex((layer) => layer.handle === router);

const countMounts = (router) =>
  stack.filter((layer) => layer.handle === router).length;

test("tenant Batch router is mounted exactly once", () => {
  assert.equal(countMounts(tenantBatchRoutes), 1);
});

test("tenant Batch router uses the correct API prefix", () => {
  const index = getMountIndex(tenantBatchRoutes);

  assert.ok(index >= 0);

  const layer = stack[index];

  assert.equal(
    layer.match("/api/tenant/batches"),
    true
  );

  assert.equal(
    layer.match("/api/tenant/batches/123"),
    true
  );

  assert.equal(
    layer.match("/api/tenant/courses"),
    false
  );
});

test("specific tenant routers run before generic Student Document router", () => {
  const courseIndex = getMountIndex(tenantCourseRoutes);
  const subjectIndex = getMountIndex(tenantSubjectRoutes);
  const batchIndex = getMountIndex(tenantBatchRoutes);
  const documentIndex = getMountIndex(tenantStudentDocumentRoutes);

  assert.ok(courseIndex >= 0);
  assert.ok(subjectIndex >= 0);
  assert.ok(batchIndex >= 0);
  assert.ok(documentIndex >= 0);

  assert.ok(courseIndex < documentIndex);
  assert.ok(subjectIndex < documentIndex);
  assert.ok(batchIndex < documentIndex);
});

test("legacy Batch router remains mounted at /api/batches", () => {
  const index = getMountIndex(legacyBatchRoutes);

  assert.ok(index >= 0);

  assert.equal(
    stack[index].match("/api/batches"),
    true
  );
});
