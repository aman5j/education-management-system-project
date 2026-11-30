
import test from "node:test";
import assert from "node:assert/strict";

import {
  calculateTenantAdmissionAmounts,
  getTenantAdmissions,
  getTenantAdmission,
  createTenantAdmission,
  updateTenantAdmission,
  deleteTenantAdmission,
} from "../controllers/tenantAdmission.controller.js";

const STUDENT_ID = "6b098f3ecfef527d1a4a93b1";
const COURSE_ID = "6b098f3ecfef527d1a4a93b2";
const BATCH_ID = "6b098f3ecfef527d1a4a93b3";
const ADMISSION_ID = "6b098f3ecfef527d1a4a93b4";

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
  populate() {
    return this;
  },
  sort() {
    return this;
  },
  skip() {
    return this;
  },
  limit() {
    return this;
  },
  select() {
    return this;
  },
  then(resolve, reject) {
    return Promise.resolve(value).then(resolve, reject);
  },
  catch(reject) {
    return Promise.resolve(value).catch(reject);
  },
});

const createAdmissionDocument = (overrides = {}) => ({
  _id: ADMISSION_ID,
  student_id: STUDENT_ID,
  course_id: COURSE_ID,
  batch_id: BATCH_ID,
  course_type: "offline",
  course_fee: 10000,
  discount_type: "Amount",
  discount_value: 1000,
  is_gst_taken: false,
  gst_amount: 0,
  final_amount: 9000,
  admission_fee: 0,
  paid_amount: 1000,
  admission_date: new Date("2026-11-30"),
  referral_source: "",
  status: "Active",
  remark: "",
  saved: false,
  deleted: false,

  async save() {
    this.saved = true;
    return this;
  },

  async deleteOne() {
    this.deleted = true;
  },

  ...overrides,
});

const createRequest = ({
  params = { id: ADMISSION_ID },
  query = {},
  body = {},
  admission = createAdmissionDocument(),
  admissions = [],
  total = admissions.length,
  student = { _id: STUDENT_ID },
  course = {
    _id: COURSE_ID,
    price: 10000,
    courseType: "offline",
  },
  batch = {
    _id: BATCH_ID,
    course_id: COURSE_ID,
  },
  students = [],
  courses = [],
  batches = [],
  createdAdmission = createAdmissionDocument(),
} = {}) => {
  const calls = {
    modelAccess: [],
    admissionFind: [],
    admissionFindById: [],
    admissionCount: [],
    admissionCreate: [],
    studentFind: [],
    courseFind: [],
    batchFind: [],
  };

  const StudentAdmission = {
    find(filter) {
      calls.admissionFind.push(filter);
      return makeQuery(admissions);
    },

    findById(id) {
      calls.admissionFindById.push(id);

      return makeQuery(
        admission && String(admission._id) === String(id)
          ? admission
          : null
      );
    },

    countDocuments: async (filter) => {
      calls.admissionCount.push(filter);
      return total;
    },

    async create(data) {
      calls.admissionCreate.push(data);
      return createdAdmission;
    },
  };

  const Student = {
    find(filter) {
      calls.studentFind.push(filter);
      return makeQuery(students);
    },

    findById() {
      return makeQuery(student);
    },
  };

  const Course = {
    find(filter) {
      calls.courseFind.push(filter);
      return makeQuery(courses);
    },

    findById() {
      return makeQuery(course);
    },
  };

  const Batch = {
    find(filter) {
      calls.batchFind.push(filter);
      return makeQuery(batches);
    },

    findById() {
      return makeQuery(batch);
    },
  };

  const models = {
    StudentAdmission,
    Student,
    Course,
    Batch,
  };

  return {
    params,
    query,
    body,
    calls,

    getTenantModel(name) {
      calls.modelAccess.push(name);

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

/* -----------------------------------------
   Fee calculation tests
----------------------------------------- */

test("calculates Amount discount correctly", () => {
  const result = calculateTenantAdmissionAmounts({
    courseFee: 10000,
    discountType: "Amount",
    discountValue: 1500,
    isGstTaken: false,
    gstAmount: 500,
    admissionFee: 200,
  });

  assert.equal(result.courseFee, 10000);
  assert.equal(result.discountAmount, 1500);
  assert.equal(result.taxableAmount, 8500);
  assert.equal(result.gstAmount, 0);
  assert.equal(result.admissionFee, 200);
  assert.equal(result.finalAmount, 8700);
});

test("calculates Percentage discount and conditional GST", () => {
  const result = calculateTenantAdmissionAmounts({
    courseFee: 10000,
    discountType: "Percentage",
    discountValue: 10,
    isGstTaken: true,
    gstAmount: 180,
    admissionFee: 100,
  });

  assert.equal(result.discountAmount, 1000);
  assert.equal(result.taxableAmount, 9000);
  assert.equal(result.gstAmount, 180);
  assert.equal(result.finalAmount, 9280);
});

test("caps Amount discount at course fee", () => {
  const result = calculateTenantAdmissionAmounts({
    courseFee: 5000,
    discountType: "Amount",
    discountValue: 7000,
    isGstTaken: false,
    gstAmount: 0,
    admissionFee: 0,
  });

  assert.equal(result.discountAmount, 5000);
  assert.equal(result.taxableAmount, 0);
  assert.equal(result.finalAmount, 0);
});

test("rejects Percentage discount above 100", () => {
  assert.throws(
    () =>
      calculateTenantAdmissionAmounts({
        courseFee: 5000,
        discountType: "Percentage",
        discountValue: 101,
        isGstTaken: false,
        gstAmount: 0,
        admissionFee: 0,
      }),
    /cannot exceed 100/
  );
});

test("rounds final amount down to whole rupees", () => {
  const result = calculateTenantAdmissionAmounts({
    courseFee: 1000.75,
    discountType: "Amount",
    discountValue: 0,
    isGstTaken: true,
    gstAmount: 100.50,
    admissionFee: 0,
  });

  assert.equal(result.finalAmount, 1101);
});

/* -----------------------------------------
   Listing tests
----------------------------------------- */

test("lists tenant admissions with pagination", async () => {
  const req = createRequest({
    admissions: [createAdmissionDocument()],
    total: 11,
    query: {
      page: "2",
      limit: "5",
      sortBy: "final_amount",
      sortOrder: "asc",
    },
  });

  const res = createResponse();

  await getTenantAdmissions(req, res, failNext);

  assert.equal(res.statusCode, 200);
  assert.equal(res.body.success, true);
  assert.equal(res.body.data.admissions.length, 1);

  assert.deepEqual(res.body.data.pagination, {
    page: 2,
    limit: 5,
    total: 11,
    totalPages: 3,
  });

  assert.ok(
    req.calls.modelAccess.includes("StudentAdmission")
  );
});

test("applies tenant Admission filters", async () => {
  const req = createRequest({
    query: {
      student_id: STUDENT_ID,
      course_id: COURSE_ID,
      batch_id: BATCH_ID,
      status: "Active",
      admittedFrom: "2026-11-01",
      admittedTo: "2026-11-30",
    },
  });

  const res = createResponse();

  await getTenantAdmissions(req, res, failNext);

  assert.equal(res.statusCode, 200);

  const filter = req.calls.admissionFind[0];

  assert.equal(filter.student_id, STUDENT_ID);
  assert.equal(filter.course_id, COURSE_ID);
  assert.equal(filter.batch_id, BATCH_ID);
  assert.equal(filter.status, "Active");
  assert.ok(filter.admission_date.$gte);
  assert.ok(filter.admission_date.$lte);
});

test("rejects invalid Admission filters and status", async () => {
  const invalidId = createRequest({
    query: { student_id: "invalid-id" },
  });

  const invalidIdResponse = createResponse();

  await getTenantAdmissions(
    invalidId,
    invalidIdResponse,
    failNext
  );

  assert.equal(invalidIdResponse.statusCode, 400);

  const invalidStatus = createRequest({
    query: { status: "Pending" },
  });

  const invalidStatusResponse = createResponse();

  await getTenantAdmissions(
    invalidStatus,
    invalidStatusResponse,
    failNext
  );

  assert.equal(invalidStatusResponse.statusCode, 400);
});

test("searches using tenant Student, Course and Batch models", async () => {
  const req = createRequest({
    query: { search: "Aman" },
    students: [{ _id: STUDENT_ID }],
    courses: [{ _id: COURSE_ID }],
    batches: [{ _id: BATCH_ID }],
  });

  const res = createResponse();

  await getTenantAdmissions(req, res, failNext);

  assert.equal(res.statusCode, 200);
  assert.equal(req.calls.studentFind.length, 1);
  assert.equal(req.calls.courseFind.length, 1);
  assert.equal(req.calls.batchFind.length, 1);

  const filter = req.calls.admissionFind[0];

  assert.ok(filter.$and);
  assert.ok(filter.$and[0].$or);
});

/* -----------------------------------------
   Single Admission tests
----------------------------------------- */

test("returns a tenant Admission by ID", async () => {
  const req = createRequest();
  const res = createResponse();

  await getTenantAdmission(req, res, failNext);

  assert.equal(res.statusCode, 200);
  assert.equal(res.body.success, true);
  assert.equal(res.body.data._id, ADMISSION_ID);
});

test("rejects invalid and missing Admission IDs", async () => {
  const invalid = createRequest({
    params: { id: "invalid" },
  });

  const invalidResponse = createResponse();

  await getTenantAdmission(
    invalid,
    invalidResponse,
    failNext
  );

  assert.equal(invalidResponse.statusCode, 400);

  const missing = createRequest({
    admission: null,
  });

  const missingResponse = createResponse();

  await getTenantAdmission(
    missing,
    missingResponse,
    failNext
  );

  assert.equal(missingResponse.statusCode, 404);
});

/* -----------------------------------------
   Create tests
----------------------------------------- */

test("creates an Admission with tenant references and calculated fees", async () => {
  const req = createRequest({
    body: {
      student_id: STUDENT_ID,
      course_id: COURSE_ID,
      batch_id: BATCH_ID,
      course_fee: 10000,
      discount_type: "Percentage",
      discount_value: 10,
      is_gst_taken: true,
      gst_amount: 180,
      admission_fee: 100,
      paid_amount: 500,
      admission_date: "2026-11-30",
      status: "Active",
    },
  });

  const res = createResponse();

  await createTenantAdmission(req, res, failNext);

  assert.equal(res.statusCode, 201);
  assert.equal(req.calls.admissionCreate.length, 1);

  const data = req.calls.admissionCreate[0];

  assert.equal(data.student_id, STUDENT_ID);
  assert.equal(data.course_id, COURSE_ID);
  assert.equal(data.batch_id, BATCH_ID);
  assert.equal(data.discount_amount, undefined);
  assert.equal(data.final_amount, 9280);
  assert.equal(data.paid_amount, 500);

  assert.ok(req.calls.modelAccess.includes("Student"));
  assert.ok(req.calls.modelAccess.includes("Course"));
  assert.ok(req.calls.modelAccess.includes("Batch"));
  assert.ok(req.calls.modelAccess.includes("StudentAdmission"));
});

test("rejects invalid IDs and missing tenant references on create", async () => {
  const invalid = createRequest({
    body: {
      student_id: "bad",
      course_id: COURSE_ID,
      batch_id: BATCH_ID,
    },
  });

  const invalidResponse = createResponse();

  await createTenantAdmission(
    invalid,
    invalidResponse,
    failNext
  );

  assert.equal(invalidResponse.statusCode, 400);
  assert.equal(invalid.calls.admissionCreate.length, 0);

  const missingStudent = createRequest({
    student: null,
    body: {
      student_id: STUDENT_ID,
      course_id: COURSE_ID,
      batch_id: BATCH_ID,
      admission_date: "2026-11-30",
    },
  });

  const missingResponse = createResponse();

  await createTenantAdmission(
    missingStudent,
    missingResponse,
    failNext
  );

  assert.equal(missingResponse.statusCode, 404);
  assert.equal(missingStudent.calls.admissionCreate.length, 0);
});

test("rejects a Batch that does not belong to the selected Course", async () => {
  const req = createRequest({
    batch: {
      _id: BATCH_ID,
      course_id: "6b098f3ecfef527d1a4a93c9",
    },
    body: {
      student_id: STUDENT_ID,
      course_id: COURSE_ID,
      batch_id: BATCH_ID,
      admission_date: "2026-11-30",
    },
  });

  const res = createResponse();

  await createTenantAdmission(req, res, failNext);

  assert.equal(res.statusCode, 400);
  assert.equal(req.calls.admissionCreate.length, 0);
});

test("rejects paid amount greater than final amount", async () => {
  const req = createRequest({
    body: {
      student_id: STUDENT_ID,
      course_id: COURSE_ID,
      batch_id: BATCH_ID,
      course_fee: 1000,
      paid_amount: 1500,
      admission_date: "2026-11-30",
    },
  });

  const res = createResponse();

  await createTenantAdmission(req, res, failNext);

  assert.equal(res.statusCode, 400);
  assert.equal(req.calls.admissionCreate.length, 0);
});

/* -----------------------------------------
   Update tests
----------------------------------------- */

test("updates an Admission and recalculates amounts", async () => {
  const admission = createAdmissionDocument();

  const req = createRequest({
    admission,
    body: {
      course_fee: 12000,
      discount_type: "Amount",
      discount_value: 2000,
      paid_amount: 500,
      status: "Completed",
    },
  });

  const res = createResponse();

  await updateTenantAdmission(req, res, failNext);

  assert.equal(res.statusCode, 200);
  assert.equal(admission.saved, true);
  assert.equal(admission.course_fee, 12000);
  assert.equal(admission.discount_amount, undefined);
  assert.equal(admission.final_amount, 10000);
  assert.equal(admission.paid_amount, 500);
  assert.equal(admission.status, "Completed");
});

test("rejects update when changed paid amount exceeds recalculated final amount", async () => {
  const admission = createAdmissionDocument({
    paid_amount: 1000,
  });

  const req = createRequest({
    admission,
    body: {
      course_fee: 1000,
      discount_value: 0,
      paid_amount: 1500,
    },
  });

  const res = createResponse();

  await updateTenantAdmission(req, res, failNext);

  assert.equal(res.statusCode, 400);
  assert.equal(admission.saved, false);
});

test("rejects update when Batch and Course relationship is invalid", async () => {
  const admission = createAdmissionDocument();

  const req = createRequest({
    admission,
    batch: {
      _id: BATCH_ID,
      course_id: "6b098f3ecfef527d1a4a93c9",
    },
    body: {},
  });

  const res = createResponse();

  await updateTenantAdmission(req, res, failNext);

  assert.equal(res.statusCode, 400);
  assert.equal(admission.saved, false);
});

/* -----------------------------------------
   Delete tests
----------------------------------------- */

test("deletes a tenant Admission", async () => {
  const admission = createAdmissionDocument();

  const req = createRequest({ admission });
  const res = createResponse();

  await deleteTenantAdmission(req, res, failNext);

  assert.equal(res.statusCode, 200);
  assert.equal(admission.deleted, true);
});

test("rejects invalid and missing Admission on delete", async () => {
  const invalid = createRequest({
    params: { id: "bad-id" },
  });

  const invalidResponse = createResponse();

  await deleteTenantAdmission(
    invalid,
    invalidResponse,
    failNext
  );

  assert.equal(invalidResponse.statusCode, 400);

  const missing = createRequest({
    admission: null,
  });

  const missingResponse = createResponse();

  await deleteTenantAdmission(
    missing,
    missingResponse,
    failNext
  );

  assert.equal(missingResponse.statusCode, 404);
});
