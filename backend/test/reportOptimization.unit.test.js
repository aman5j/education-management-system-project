import test from "node:test";
import assert from "node:assert/strict";
import mongoose from "mongoose";

import StudentAdmission from "../src/models/StudentAdmission.js";
import Student from "../src/models/Student.js";
import Course from "../src/models/Course.js";
import Batch from "../src/models/Batch.js";
import Payment from "../src/models/Payment.js";
import Attendance from "../src/models/Attendance.js";
import Category from "../src/models/Category.js";
import LeaveRequest from "../src/models/LeaveRequest.js";

import {
  getPendingFeeReportFilters,
  getPendingFeeReport,
} from "../src/controllers/pendingFeeReport.controller.js";
import { getFeeReport } from "../src/controllers/feeReport.controller.js";
import { getPaymentReport } from "../src/controllers/paymentReport.controller.js";
import { getBatchReport } from "../src/controllers/batchReport.controller.js";
import { getCourseReport } from "../src/controllers/courseReport.controller.js";
import { getAttendanceReport } from "../src/controllers/attendanceReport.controller.js";
import { reviewLeaveRequest } from "../src/controllers/leaveRequest.controller.js";

const INSTITUTE_A = new mongoose.Types.ObjectId("660000000000000000000001");
const INSTITUTE_B = new mongoose.Types.ObjectId("660000000000000000000002");
const COURSE_1 = new mongoose.Types.ObjectId("660000000000000000000011");
const BATCH_1 = new mongoose.Types.ObjectId("660000000000000000000021");
const STUDENT_1 = new mongoose.Types.ObjectId("660000000000000000000031");
const ADMIN_1 = new mongoose.Types.ObjectId("660000000000000000000041");

const createMockRes = () => {
  const res = {
    statusCode: 200,
    body: null,
    status(code) {
      this.statusCode = code;
      return this;
    },
    json(payload) {
      this.body = payload;
      return this;
    },
  };
  return res;
};

const createChain = (result) => {
  const chain = {
    populateArgs: [],
    select() {
      return chain;
    },
    sort() {
      return chain;
    },
    skip() {
      return chain;
    },
    limit() {
      return chain;
    },
    populate(arg) {
      chain.populateArgs.push(arg);
      return chain;
    },
    lean() {
      return Promise.resolve(result);
    },
  };
  return chain;
};

const patch = (obj, key, fn) => {
  const orig = obj[key];
  obj[key] = fn;
  return () => {
    obj[key] = orig;
  };
};

// ==================================================
// PENDING FEE REPORT — P0 TENANT ISOLATION & $FACET
// ==================================================

test("pendingFeeReport rejects missing and invalid institute context with 403", async () => {
  for (const req of [
    { query: {}, institute: undefined },
    { query: {}, institute: { instituteId: "not-an-objectid" } },
  ]) {
    const res1 = createMockRes();
    await getPendingFeeReportFilters(req, res1, (err) => {
      throw err;
    });
    assert.equal(res1.statusCode, 403);
    assert.equal(res1.body.success, false);

    const res2 = createMockRes();
    await getPendingFeeReport(req, res2, (err) => {
      throw err;
    });
    assert.equal(res2.statusCode, 403);
    assert.equal(res2.body.success, false);
  }
});

test("getPendingFeeReportFilters scopes all queries and batch populate to instituteId and filters orphan batches", async () => {
  const captured = {};
  const restors = [
    patch(Course, "find", (q) => {
      captured.courseQuery = q;
      return createChain([{ _id: COURSE_1, courseTitle: "BCA" }]);
    }),
    patch(Batch, "find", (q) => {
      captured.batchQuery = q;
      const chain = createChain([
        {
          _id: BATCH_1,
          batch_name: "Morning",
          course_id: { _id: COURSE_1, courseTitle: "BCA" },
          status: "Ongoing",
        },
        {
          _id: new mongoose.Types.ObjectId(),
          batch_name: "CrossInstituteBatch",
          course_id: null,
          status: "Ongoing",
        },
      ]);
      captured.batchChain = chain;
      return chain;
    }),
    patch(Student, "find", (q) => {
      captured.studentQuery = q;
      return createChain([{ _id: STUDENT_1, firstName: "Asha" }]);
    }),
  ];

  try {
    const req = {
      institute: { instituteId: String(INSTITUTE_A) },
      query: { instituteId: String(INSTITUTE_B) },
    };
    const res = createMockRes();
    await getPendingFeeReportFilters(req, res, (err) => {
      throw err;
    });

    assert.equal(res.statusCode, 200);
    assert.equal(String(captured.courseQuery.instituteId), String(INSTITUTE_A));
    assert.equal(String(captured.batchQuery.instituteId), String(INSTITUTE_A));
    assert.equal(String(captured.studentQuery.instituteId), String(INSTITUTE_A));
    assert.equal(
      String(captured.batchChain.populateArgs[0].match.instituteId),
      String(INSTITUTE_A)
    );
    assert.equal(res.body.data.batches.length, 1);
    assert.equal(res.body.data.batches[0].batch_name, "Morning");
  } finally {
    restors.forEach((fn) => fn());
  }
});

test("getPendingFeeReport uses tenant-scoped $facet pipeline, ignores untrusted query.instituteId, and supports partial student search without $in", async () => {
  const pipelines = [];
  const restore = patch(StudentAdmission, "aggregate", (pipeline) => {
    pipelines.push(pipeline);
    return Promise.resolve([
      {
        summary: [
          {
            studentsWithPendingFees: 1,
            pendingAdmissions: 1,
            totalFinalFees: 10000,
            totalPaid: 3000,
            totalPending: 7000,
            unpaidAdmissions: 0,
            partiallyPaidAdmissions: 1,
          },
        ],
        rows: [
          {
            _id: new mongoose.Types.ObjectId("660000000000000000000099"),
            student: {
              _id: STUDENT_1,
              rollNo: "R-101",
              firstName: "Asha",
              surname: "Patel",
              fatherName: "Ramesh",
              mobile: "9999999999",
              alternateMobile: "",
              email: "asha@example.com",
              address: "Main St",
              pincode: "400001",
            },
            course: { _id: COURSE_1, courseTitle: "BCA" },
            batch: { _id: BATCH_1, batch_name: "Morning" },
            admission_date: new Date("2026-10-01T00:00:00.000Z"),
            course_fee: 10000,
            discount_value: 0,
            gst_amount: 0,
            admission_fee: 0,
            final_amount: 10000,
            paid_amount: 3000,
            status: "Active",
          },
        ],
      },
    ]);
  });

  try {
    const req = {
      institute: { instituteId: String(INSTITUTE_A) },
      query: {
        instituteId: String(INSTITUTE_B),
        student_search: "ash",
        page: "1",
        limit: "10",
      },
    };
    const res = createMockRes();
    await getPendingFeeReport(req, res, (err) => {
      throw err;
    });

    assert.equal(res.statusCode, 200);
    assert.equal(pipelines.length, 1);

    const p = pipelines[0];
    assert.equal(String(p[0].$match.instituteId), String(INSTITUTE_A));
    assert.equal(p[0].$match.student_id, undefined);

    const studentLookup = p.find(
      (s) => s.$lookup && s.$lookup.from === Student.collection.name
    );
    assert.ok(studentLookup, "Expected student $lookup stage");
    assert.equal(
      String(studentLookup.$lookup.pipeline[0].$match.instituteId),
      String(INSTITUTE_A)
    );

    const searchStage = p.find((s) => s.$match && Array.isArray(s.$match.$or));
    assert.ok(searchStage, "Expected regex search stage across 9 student fields");
    assert.equal(searchStage.$match.$or.length, 9);

    const facetStage = p.find((s) => s.$facet);
    assert.ok(facetStage, "Expected $facet stage");
    const courseLookup = facetStage.$facet.rows.find(
      (s) => s.$lookup && s.$lookup.from === Course.collection.name
    );
    const batchLookup = facetStage.$facet.rows.find(
      (s) => s.$lookup && s.$lookup.from === Batch.collection.name
    );
    assert.equal(
      String(courseLookup.$lookup.pipeline[0].$match.instituteId),
      String(INSTITUTE_A)
    );
    assert.equal(
      String(batchLookup.$lookup.pipeline[0].$match.instituteId),
      String(INSTITUTE_A)
    );

    assert.equal(res.body.data.summary.totalPending, 7000);
    assert.equal(res.body.data.rows.length, 1);
    assert.equal(res.body.data.rows[0].student.name, "Asha Patel");
    assert.equal(res.body.data.rows[0].payment_status, "Partial");
    assert.equal(res.body.data.rows[0].remaining_amount, 7000);
    assert.deepEqual(res.body.data.pagination, {
      page: 1,
      limit: 10,
      total: 1,
      totalPages: 1,
    });
  } finally {
    restore();
  }
});

test("getPendingFeeReport clamps out-of-range page and handles empty results", async () => {
  let callCount = 0;
  const restore = patch(StudentAdmission, "aggregate", () => {
    callCount += 1;
    if (callCount === 1) {
      return Promise.resolve([
        {
          summary: [
            {
              studentsWithPendingFees: 2,
              pendingAdmissions: 12,
              totalFinalFees: 12000,
              totalPaid: 0,
              totalPending: 12000,
              unpaidAdmissions: 12,
              partiallyPaidAdmissions: 0,
            },
          ],
          rows: [],
        },
      ]);
    }
    return Promise.resolve([
      {
        _id: new mongoose.Types.ObjectId(),
        student: null,
        course: null,
        batch: null,
        admission_date: new Date("2026-10-01T00:00:00.000Z"),
        course_fee: 1000,
        discount_value: 0,
        gst_amount: 0,
        admission_fee: 0,
        final_amount: 1000,
        paid_amount: 0,
        status: "Active",
      },
    ]);
  });

  try {
    const req = {
      institute: { instituteId: String(INSTITUTE_A) },
      query: { page: "99", limit: "10" },
    };
    const res = createMockRes();
    await getPendingFeeReport(req, res, (err) => {
      throw err;
    });

    assert.equal(callCount, 2);
    assert.equal(res.body.data.pagination.page, 2);
    assert.equal(res.body.data.pagination.totalPages, 2);
    assert.equal(res.body.data.rows.length, 1);
  } finally {
    restore();
  }

  const restoreEmpty = patch(StudentAdmission, "aggregate", () =>
    Promise.resolve([{ summary: [], rows: [] }])
  );
  try {
    const req = {
      institute: { instituteId: String(INSTITUTE_A) },
      query: { page: "1", limit: "10" },
    };
    const res = createMockRes();
    await getPendingFeeReport(req, res, (err) => {
      throw err;
    });
    assert.equal(res.body.data.summary.pendingAdmissions, 0);
    assert.deepEqual(res.body.data.rows, []);
    assert.deepEqual(res.body.data.pagination, {
      page: 1,
      limit: 10,
      total: 0,
      totalPages: 0,
    });
  } finally {
    restoreEmpty();
  }
});

// ==================================================
// FEE, PAYMENT, BATCH, COURSE, ATTENDANCE REPORTS
// ==================================================

test("feeReport enforces institute context and aggregates via $facet with accurate row indexing", async () => {
  const res403 = createMockRes();
  await getFeeReport({ query: {}, institute: null }, res403, (err) => {
    throw err;
  });
  assert.equal(res403.statusCode, 403);

  let capturedPipeline = null;
  const restore = patch(StudentAdmission, "aggregate", (pipeline) => {
    capturedPipeline = pipeline;
    return Promise.resolve([
      {
        summary: [
          {
            studentIds: [STUDENT_1],
            totalAdmissions: 11,
            totalCourseFees: 11000,
            totalDiscount: 500,
            totalGst: 100,
            totalAdmissionFees: 200,
            totalFinalFees: 10800,
            totalPaid: 5800,
            totalPending: 5000,
            fullyPaid: 5,
            partiallyPaid: 4,
            unpaid: 2,
          },
        ],
        rows: [
          {
            _id: new mongoose.Types.ObjectId(),
            student: { _id: STUDENT_1, rollNo: "R-1", firstName: "A", surname: "B" },
            course: { _id: COURSE_1, courseTitle: "BCA", courseType: "Degree" },
            batch: { _id: BATCH_1, batch_name: "M1" },
            admission_date: new Date("2026-10-01T00:00:00.000Z"),
            course_fee: 1000,
            discount_value: 0,
            gst_amount: 0,
            admission_fee: 0,
            final_amount: 1000,
            paid_amount: 1000,
            status: "Active",
          },
        ],
      },
    ]);
  });

  try {
    const res = createMockRes();
    await getFeeReport(
      {
        institute: { instituteId: String(INSTITUTE_A) },
        query: { page: "2", limit: "10" },
      },
      res,
      (err) => {
        throw err;
      }
    );

    assert.equal(res.statusCode, 200);
    assert.equal(String(capturedPipeline[0].$match.instituteId), String(INSTITUTE_A));
    assert.equal(res.body.data.summary.totalStudents, 1);
    assert.equal(res.body.data.summary.totalPending, 5000);
    assert.equal(res.body.data.fees[0].index, 11);
    assert.equal(res.body.data.fees[0].payment_status, "Paid");
  } finally {
    restore();
  }
});

test("paymentReport enforces institute context and preserves paymentModeSummary via $facet", async () => {
  const res403 = createMockRes();
  await getPaymentReport({ query: {}, institute: null }, res403);
  assert.equal(res403.statusCode, 403);

  let capturedPipeline = null;
  const restore = patch(Payment, "aggregate", (pipeline) => {
    capturedPipeline = pipeline;
    return Promise.resolve([
      {
        summary: [
          {
            studentIds: [STUDENT_1],
            totalTransactions: 2,
            totalCollected: 1500,
            pendingAmount: 500,
            overdueAmount: 0,
            failedAmount: 0,
          },
        ],
        paymentModeSummary: [{ _id: "UPI", amount: 1500 }],
        rows: [
          {
            _id: new mongoose.Types.ObjectId(),
            receipt_no: "REC-1",
            payment_date: new Date("2026-10-01T00:00:00.000Z"),
            payment_mode: "UPI",
            amount: 1500,
            status: "Verified",
            notes: "",
            student: { _id: STUDENT_1, rollNo: "R-1", firstName: "A", surname: "B" },
            admission: {
              course: { courseTitle: "BCA" },
              batch: { batch_name: "M1" },
            },
          },
        ],
      },
    ]);
  });

  try {
    const res = createMockRes();
    await getPaymentReport(
      {
        institute: { instituteId: String(INSTITUTE_A) },
        query: { page: "1", limit: "10" },
      },
      res
    );

    assert.equal(res.statusCode, 200);
    assert.equal(String(capturedPipeline[0].$match.instituteId), String(INSTITUTE_A));
    assert.equal(res.body.data.summary.totalFeesCollected, 1500);
    assert.deepEqual(res.body.data.paymentModeSummary, [
      { mode: "Cash", amount: 0 },
      { mode: "UPI", amount: 1500 },
      { mode: "Card", amount: 0 },
      { mode: "Bank Transfer", amount: 0 },
    ]);
    assert.equal(res.body.data.transactions[0].course, "BCA");
  } finally {
    restore();
  }
});

test("batchReport aggregates admissions in MongoDB without redundant populates", async () => {
  const restores = [
    patch(Batch, "find", () =>
      createChain([
        {
          _id: BATCH_1,
          course_id: { _id: COURSE_1, courseTitle: "BCA" },
          batch_name: "M1",
          max_seats: 30,
          available_seats: 20,
          status: "Ongoing",
        },
      ])
    ),
    patch(StudentAdmission, "aggregate", (pipeline) => {
      assert.equal(String(pipeline[0].$match.instituteId), String(INSTITUTE_A));
      return Promise.resolve([
        {
          byBatch: [
            {
              _id: BATCH_1,
              studentIds: [STUDENT_1],
              totalAdmissions: 1,
              activeAdmissions: 1,
              completedAdmissions: 0,
              droppedAdmissions: 0,
              totalCourseFees: 10000,
              totalPaidAmount: 4000,
              totalRemainingAmount: 6000,
            },
          ],
          uniqueStudents: [{ count: 1 }],
        },
      ]);
    }),
  ];

  try {
    const res = createMockRes();
    await getBatchReport(
      {
        institute: { instituteId: String(INSTITUTE_A) },
        query: { page: "1", limit: "10" },
      },
      res,
      (err) => {
        throw err;
      }
    );

    assert.equal(res.statusCode, 200);
    assert.equal(res.body.data.summary.totalStudents, 1);
    assert.equal(res.body.data.summary.totalOccupiedSeats, 10);
    assert.equal(res.body.data.batches[0].occupancyPercentage, 33.33);
  } finally {
    restores.forEach((fn) => fn());
  }
});

test("courseReport aggregates admissions in MongoDB without redundant populates", async () => {
  const restores = [
    patch(Course, "distinct", () => Promise.resolve([])),
    patch(Category, "find", () => createChain([])),
    patch(Course, "find", () =>
      createChain([{ _id: COURSE_1, courseTitle: "BCA", status: "Published" }])
    ),
    patch(StudentAdmission, "aggregate", (pipeline) => {
      assert.equal(String(pipeline[0].$match.instituteId), String(INSTITUTE_A));
      return Promise.resolve([
        {
          byCourse: [
            {
              _id: COURSE_1,
              studentIds: [STUDENT_1],
              totalAdmissions: 1,
              activeAdmissions: 1,
              completedAdmissions: 0,
              droppedAdmissions: 0,
              totalCourseFees: 12000,
              totalPaidAmount: 7000,
              totalRemainingAmount: 5000,
            },
          ],
          uniqueStudents: [{ studentIds: [STUDENT_1] }],
        },
      ]);
    }),
  ];

  try {
    const res = createMockRes();
    await getCourseReport(
      {
        institute: { instituteId: String(INSTITUTE_A) },
        query: { page: "1", limit: "10" },
      },
      res,
      (err) => {
        throw err;
      }
    );

    assert.equal(res.statusCode, 200);
    assert.equal(res.body.data.summary.totalStudents, 1);
    assert.equal(res.body.data.summary.totalRemainingAmount, 5000);
  } finally {
    restores.forEach((fn) => fn());
  }
});

test("attendanceReport consolidates breakdowns into a single $facet aggregate call", async () => {
  let aggregateCalls = 0;
  let countCalls = 0;
  const restores = [
    patch(Attendance, "aggregate", (pipeline) => {
      aggregateCalls += 1;
      assert.ok(pipeline.some((s) => s.$facet), "Expected consolidated $facet stage");
      return Promise.resolve([
        {
          totals: [
            { totalRecords: 4, present: 3, absent: 1, leave: 0, late: 0 },
          ],
          statusBreakdown: [
            { _id: "Absent", count: 1 },
            { _id: "Present", count: 3 },
          ],
          studentBreakdown: [],
          courseBreakdown: [],
          batchBreakdown: [],
        },
      ]);
    }),
    patch(Attendance, "countDocuments", () => {
      countCalls += 1;
      return Promise.resolve(4);
    }),
    patch(Attendance, "find", () => createChain([])),
  ];

  try {
    const res = createMockRes();
    await getAttendanceReport(
      {
        institute: { instituteId: String(INSTITUTE_A) },
        query: { page: "1", limit: "10" },
      },
      res,
      (err) => {
        throw err;
      }
    );

    assert.equal(res.statusCode, 200);
    assert.equal(aggregateCalls, 1);
    assert.equal(countCalls, 0);
    assert.equal(res.body.data.summary.attendancePercentage, 75);
    assert.equal(res.body.data.pagination.total, 4);
  } finally {
    restores.forEach((fn) => fn());
  }
});

// ==================================================
// LEAVE REQUEST — BULKWRITE N+1 FIX
// ==================================================

test("reviewLeaveRequest batches attendance writes with bulkWrite and handles concurrent 11000 conflicts", async () => {
  const reqId = new mongoose.Types.ObjectId("660000000000000000000077");
  const mockRequestDoc = {
    _id: reqId,
    student_id: STUDENT_1,
    course_id: COURSE_1,
    batch_id: BATCH_1,
    from_date: new Date("2026-10-01T00:00:00.000Z"),
    to_date: new Date("2026-10-02T00:00:00.000Z"),
    status: "Pending",
    async save() {
      return this;
    },
  };

  let capturedBulkOps = null;
  const restores = [
    patch(LeaveRequest, "findOne", () => Promise.resolve(mockRequestDoc)),
    patch(Attendance, "find", () =>
      createChain([
        {
          attendance_date: new Date("2026-10-01T00:00:00.000Z"),
          status: "Absent",
        },
      ])
    ),
    patch(Attendance, "bulkWrite", (ops, opts) => {
      capturedBulkOps = { ops, opts };
      return Promise.resolve({ ok: 1 });
    }),
  ];

  // After save(), populateLeave calls LeaveRequest.findOne(...) with .populate()
  let findOneCall = 0;
  LeaveRequest.findOne = () => {
    findOneCall += 1;
    if (findOneCall === 1) return Promise.resolve(mockRequestDoc);
    return createChain(mockRequestDoc);
  };

  try {
    const res = createMockRes();
    await reviewLeaveRequest(
      {
        params: { id: String(reqId) },
        body: { decision: "Approved" },
        user: { _id: ADMIN_1 },
        institute: { instituteId: INSTITUTE_A },
      },
      res,
      (err) => {
        throw err;
      }
    );

    assert.equal(res.statusCode, 200);
    assert.ok(capturedBulkOps, "Expected Attendance.bulkWrite to be called");
    assert.equal(capturedBulkOps.opts.ordered, false);
    assert.equal(capturedBulkOps.ops.length, 2);
    assert.ok(capturedBulkOps.ops[0].updateOne);
    assert.ok(capturedBulkOps.ops[1].insertOne);
  } finally {
    restores.forEach((fn) => fn());
  }

  // Verify concurrent 11000 turning into Present returns 409
  const restoresRace = [
    patch(LeaveRequest, "findOne", () =>
      Promise.resolve({ ...mockRequestDoc, status: "Pending" })
    ),
    patch(Attendance, "find", (query) => {
      if (query.attendance_date?.$in?.length === 1) {
        return createChain([{ status: "Present" }]);
      }
      return createChain([]);
    }),
    patch(Attendance, "bulkWrite", () => {
      const err = new Error("duplicate");
      err.writeErrors = [{ code: 11000, index: 0 }];
      return Promise.reject(err);
    }),
  ];

  try {
    const res = createMockRes();
    await reviewLeaveRequest(
      {
        params: { id: String(reqId) },
        body: { decision: "Approved" },
        user: { _id: ADMIN_1 },
        institute: { instituteId: INSTITUTE_A },
      },
      res,
      (err) => {
        throw err;
      }
    );

    assert.equal(res.statusCode, 409);
  } finally {
    restoresRace.forEach((fn) => fn());
  }
});
