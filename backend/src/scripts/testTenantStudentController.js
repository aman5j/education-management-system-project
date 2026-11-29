
import test from "node:test";
import assert from "node:assert/strict";

import {
  getTenantAttendanceRoster,
  getTenantStudents,
  getTenantStudent,
  createTenantStudent,
  updateTenantStudent,
  updateTenantStudentStatus,
  deleteTenantStudent,
} from "../controllers/tenantStudent.controller.js";

const STUDENT_ID = "6b098f3ecfef527d1a4a93b4";
const BATCH_ID = "6b098f3ecfef527d1a4a93b5";
const COURSE_ID = "6b098f3ecfef527d1a4a93b6";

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
  select() { return this; },
  sort() { return this; },
  skip() { return this; },
  limit() { return this; },
  populate() { return this; },
  lean() { return this; },
  then(resolve, reject) {
    return Promise.resolve(value).then(resolve, reject);
  },
  catch(reject) {
    return Promise.resolve(value).catch(reject);
  },
});

const createStudentDocument = (overrides = {}) => ({
  _id: STUDENT_ID,
  rollNo: "STU001",
  firstName: "Aman",
  surname: "Prajapati",
  fatherName: "Father",
  motherName: "Mother",
  relationship: "Father",
  dob: null,
  gender: "Male",
  mobile: "9876543210",
  alternateMobile: "",
  email: "aman@example.com",
  address: "",
  pincode: "",
  profileImage: "",
  signature: "",
  showFatherName: true,
  showSurname: true,
  status: "active",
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
  params = { id: STUDENT_ID },
  query = {},
  body = {},
  student = createStudentDocument(),
  students = [],
  total = students.length,
  duplicateRollNo = false,
  duplicateEmail = false,
  dependencies = {},
  admissions = [],
  batch = { _id: BATCH_ID },
  createdStudent = null,
} = {}) => {
  const calls = {
    studentFind: [],
    studentFindById: [],
    studentCreate: [],
    studentFindByIdAndUpdate: [],
    studentExists: [],
    admissionDistinct: [],
    batchFindOne: [],
    dependencyChecks: [],
  };

  const Student = {
    find(filter) {
      calls.studentFind.push(filter);
      return makeQuery(students);
    },

    countDocuments: async () => total,

    findById(id) {
      calls.studentFindById.push(id);

      return makeQuery(
        student && String(student._id) === String(id)
          ? student
          : null
      );
    },

    exists: async (filter) => {
      calls.studentExists.push(filter);

      if (filter.rollNo) return duplicateRollNo;
      if (filter.email) return duplicateEmail;

      return false;
    },

    async create(data) {
      calls.studentCreate.push(data);
      return createdStudent || createStudentDocument(data);
    },

    async findByIdAndUpdate(id, update) {
      calls.studentFindByIdAndUpdate.push({
        id,
        update,
      });

      if (!student) return null;

      Object.assign(student, update);
      return student;
    },
  };

  const StudentAdmission = {
    distinct: async (field, filter) => {
      calls.admissionDistinct.push({ field, filter });
      return admissions;
    },

    exists: async (filter) => {
      calls.dependencyChecks.push({
        name: "StudentAdmission",
        filter,
      });

      return Boolean(dependencies.StudentAdmission);
    },
  };

  const Batch = {
    findOne(filter) {
      calls.batchFindOne.push(filter);
      return makeQuery(batch);
    },
  };

  const dependencyNames = [
    "Payment",
    "Attendance",
    "User",
    "ExamResult",
    "HallTicket",
    "PracticeAttempt",
    "AssignmentSubmission",
    "AssignmentEvaluation",
    "Certificate",
    "LeaveRequest",
    "SupportTicket",
    "ExamAccessRequest",
  ];

  const dependencyModels = Object.fromEntries(
    dependencyNames.map((name) => [
      name,
      {
        exists: async (filter) => {
          calls.dependencyChecks.push({ name, filter });
          return Boolean(dependencies[name]);
        },
      },
    ])
  );

  const models = {
    Student,
    StudentAdmission,
    Batch,
    ...dependencyModels,
  };

  return {
    params,
    query,
    body,
    calls,

    getTenantModel(name) {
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

test("lists tenant students with pagination and search filters", async () => {
  const req = createRequest({
    query: {
      search: "Aman",
      status: "active",
      page: "2",
      limit: "5",
      sortBy: "firstName",
      sortOrder: "asc",
    },
    students: [createStudentDocument()],
    total: 11,
  });

  const res = createResponse();

  await getTenantStudents(req, res, failNext);

  assert.equal(res.statusCode, 200);
  assert.equal(res.body.success, true);
  assert.equal(res.body.data.students.length, 1);
  assert.equal(res.body.data.pagination.page, 2);
  assert.equal(res.body.data.pagination.limit, 5);
  assert.equal(res.body.data.pagination.total, 11);

  assert.equal(req.calls.studentFind[0].status, "active");
  assert.ok(req.calls.studentFind[0].$or);
});

test("rejects invalid student status filter", async () => {
  const req = createRequest({
    query: { status: "pending" },
  });

  const res = createResponse();

  await getTenantStudents(req, res, failNext);

  assert.equal(res.statusCode, 400);
  assert.equal(res.body.errorCode, "INVALID_STUDENT_STATUS");
});

test("filters students using tenant admissions", async () => {
  const req = createRequest({
    query: {
      course_id: COURSE_ID,
      batch_id: BATCH_ID,
    },
    admissions: [STUDENT_ID],
    students: [createStudentDocument()],
  });

  const res = createResponse();

  await getTenantStudents(req, res, failNext);

  assert.equal(res.statusCode, 200);
  assert.deepEqual(
    req.calls.admissionDistinct[0].filter,
    {
      course_id: COURSE_ID,
      batch_id: BATCH_ID,
    }
  );

  assert.deepEqual(
    req.calls.studentFind[0]._id,
    { $in: [STUDENT_ID] }
  );
});

test("rejects invalid course and batch filters", async () => {
  const invalidCourse = createRequest({
    query: { course_id: "bad-id" },
  });

  const courseResponse = createResponse();

  await getTenantStudents(
    invalidCourse,
    courseResponse,
    failNext
  );

  assert.equal(courseResponse.statusCode, 400);
  assert.equal(
    courseResponse.body.errorCode,
    "INVALID_COURSE_ID"
  );

  const invalidBatch = createRequest({
    query: { batch_id: "bad-id" },
  });

  const batchResponse = createResponse();

  await getTenantStudents(
    invalidBatch,
    batchResponse,
    failNext
  );

  assert.equal(batchResponse.statusCode, 400);
  assert.equal(
    batchResponse.body.errorCode,
    "INVALID_BATCH_ID"
  );
});

test("returns a tenant student by valid ID", async () => {
  const req = createRequest();
  const res = createResponse();

  await getTenantStudent(req, res, failNext);

  assert.equal(res.statusCode, 200);
  assert.equal(res.body.data.rollNo, "STU001");
});

test("rejects invalid and missing student IDs", async () => {
  const invalid = createRequest({
    params: { id: "invalid" },
  });

  const invalidResponse = createResponse();

  await getTenantStudent(
    invalid,
    invalidResponse,
    failNext
  );

  assert.equal(invalidResponse.statusCode, 400);

  const missing = createRequest({
    student: null,
  });

  const missingResponse = createResponse();

  await getTenantStudent(
    missing,
    missingResponse,
    failNext
  );

  assert.equal(missingResponse.statusCode, 404);
});

test("creates a student with normalized email and roll number", async () => {
  const req = createRequest({
    body: {
      rollNo: " STU100 ",
      firstName: " Aman ",
      mobile: "9876543210",
      email: " AMAN@EXAMPLE.COM ",
      surname: "Prajapati",
      showFatherName: "false",
      showSurname: "true",
    },
  });

  const res = createResponse();

  await createTenantStudent(req, res, failNext);

  assert.equal(res.statusCode, 201);
  assert.equal(req.calls.studentCreate.length, 1);
  assert.equal(req.calls.studentCreate[0].rollNo, "STU100");
  assert.equal(req.calls.studentCreate[0].firstName, "Aman");
  assert.equal(
    req.calls.studentCreate[0].email,
    "aman@example.com"
  );
  assert.equal(
    req.calls.studentCreate[0].showFatherName,
    false
  );
  assert.equal(
    req.calls.studentCreate[0].showSurname,
    true
  );
});

test("rejects duplicate student roll number and email", async () => {
  const duplicateRoll = createRequest({
    duplicateRollNo: true,
    body: {
      rollNo: "STU001",
      firstName: "Aman",
      mobile: "9876543210",
      email: "new@example.com",
    },
  });

  const rollResponse = createResponse();

  await createTenantStudent(
    duplicateRoll,
    rollResponse,
    failNext
  );

  assert.equal(rollResponse.statusCode, 409);
  assert.equal(
    rollResponse.body.errorCode,
    "DUPLICATE_ROLL_NUMBER"
  );

  const duplicateEmail = createRequest({
    duplicateEmail: true,
    body: {
      rollNo: "STU002",
      firstName: "Aman",
      mobile: "9876543210",
      email: "aman@example.com",
    },
  });

  const emailResponse = createResponse();

  await createTenantStudent(
    duplicateEmail,
    emailResponse,
    failNext
  );

  assert.equal(emailResponse.statusCode, 409);
  assert.equal(
    emailResponse.body.errorCode,
    "DUPLICATE_STUDENT_EMAIL"
  );
});

test("rejects invalid student creation data", async () => {
  const req = createRequest({
    body: {
      rollNo: "",
      firstName: "",
      mobile: "",
      email: "",
    },
  });

  const res = createResponse();

  await createTenantStudent(req, res, failNext);

  assert.equal(res.statusCode, 400);
  assert.equal(req.calls.studentCreate.length, 0);
});

test("updates student fields without changing roll number", async () => {
  const student = createStudentDocument();

  const req = createRequest({
    student,
    body: {
      rollNo: "CHANGED-ROLL",
      firstName: "Updated Aman",
      email: " UPDATED@EXAMPLE.COM ",
      mobile: "9999999999",
    },
  });

  const res = createResponse();

  await updateTenantStudent(req, res, failNext);

  assert.equal(res.statusCode, 200);
  assert.equal(student.firstName, "Updated Aman");
  assert.equal(student.email, "updated@example.com");
  assert.equal(student.mobile, "9999999999");
  assert.equal(student.rollNo, "STU001");
  assert.equal(student.saved, true);
});

test("rejects duplicate email during student update", async () => {
  const req = createRequest({
    duplicateEmail: true,
    body: {
      email: "other@example.com",
    },
  });

  const res = createResponse();

  await updateTenantStudent(req, res, failNext);

  assert.equal(res.statusCode, 409);
  assert.equal(
    res.body.errorCode,
    "DUPLICATE_STUDENT_EMAIL"
  );
});

test("updates student status only to allowed values", async () => {
  const student = createStudentDocument();

  const req = createRequest({
    student,
    body: { status: "inactive" },
  });

  const res = createResponse();

  await updateTenantStudentStatus(req, res, failNext);

  assert.equal(res.statusCode, 200);
  assert.equal(student.status, "inactive");

  const invalid = createRequest({
    body: { status: "pending" },
  });

  const invalidResponse = createResponse();

  await updateTenantStudentStatus(
    invalid,
    invalidResponse,
    failNext
  );

  assert.equal(invalidResponse.statusCode, 400);
});

test("prevents deleting a student with linked records", async () => {
  const req = createRequest({
    dependencies: {
      Payment: true,
    },
  });

  const res = createResponse();

  await deleteTenantStudent(req, res, failNext);

  assert.equal(res.statusCode, 409);
  assert.equal(
    res.body.errorCode,
    "STUDENT_HAS_LINKED_RECORDS"
  );
});

test("deletes a student when no linked records exist", async () => {
  const student = createStudentDocument();

  const req = createRequest({ student });
  const res = createResponse();

  await deleteTenantStudent(req, res, failNext);

  assert.equal(res.statusCode, 200);
  assert.equal(student.deleted, true);
  assert.equal(req.calls.dependencyChecks.length, 13);
});

test("attendance roster uses active tenant admissions", async () => {
  const req = createRequest({
    query: {
      course_id: COURSE_ID,
      batch_id: BATCH_ID,
    },
    admissions: [STUDENT_ID],
    students: [createStudentDocument()],
  });

  const res = createResponse();

  await getTenantAttendanceRoster(req, res, failNext);

  assert.equal(res.statusCode, 200);
  assert.equal(res.body.data.students.length, 1);

  assert.deepEqual(
    req.calls.admissionDistinct[0].filter,
    {
      course_id: COURSE_ID,
      batch_id: BATCH_ID,
      status: "Active",
    }
  );
});

test("rejects attendance roster when batch does not belong to course", async () => {
  const req = createRequest({
    query: {
      course_id: COURSE_ID,
      batch_id: BATCH_ID,
    },
    batch: null,
  });

  const res = createResponse();

  await getTenantAttendanceRoster(req, res, failNext);

  assert.equal(res.statusCode, 400);
  assert.equal(
    res.body.errorCode,
    "BATCH_COURSE_MISMATCH"
  );
});

test("uses only tenant model accessors and no global Student imports", async () => {
  const fs = await import("node:fs/promises");

  const code = await fs.readFile(
    new URL(
      "../controllers/tenantStudent.controller.js",
      import.meta.url
    ),
    "utf8"
  );

  assert.match(code, /req\.getTenantModel/);

  assert.doesNotMatch(
    code,
    /from\s+["']\.\.\/models\/(Student|StudentAdmission|Batch|Payment|Attendance|User)\.js["']/
  );
});
