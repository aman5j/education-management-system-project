import assert from "node:assert/strict";
import { test } from "node:test";
import mongoose from "mongoose";

import StudentAdmission from "../src/models/StudentAdmission.js";
import Course from "../src/models/Course.js";
import Payment from "../src/models/Payment.js";
import Expense from "../src/models/Expense.js";
import Attendance from "../src/models/Attendance.js";
import Exam from "../src/models/Exam.js";
import ExamResult from "../src/models/ExamResult.js";
import HallTicket from "../src/models/HallTicket.js";
import Note from "../src/models/Note.js";
import Assignment from "../src/models/Assignment.js";
import LeaveRequest from "../src/models/LeaveRequest.js";
import SupportTicket from "../src/models/SupportTicket.js";
import PracticeTest from "../src/models/PracticeTest.js";
import PracticeAttempt from "../src/models/PracticeAttempt.js";
import Certificate from "../src/models/Certificate.js";
import LiveClass from "../src/models/LiveClass.js";
import User from "../src/models/User.js";
import Notification from "../src/models/Notification.js";

import { buildDashboardOverview } from "../src/services/dashboardOverview.service.js";
import { getDashboardOverview } from "../src/controllers/dashboard.controller.js";
import dashboardRouter from "../src/routes/dashboard.routes.js";

const makeChain = (result) => {
  const chain = {
    select() { return chain; },
    sort() { return chain; },
    limit() { return chain; },
    populate() { return chain; },
    lean() { return Promise.resolve(result); },
    then(resolve, reject) { return Promise.resolve(result).then(resolve, reject); },
  };
  return chain;
};

const withStubbedModels = async (overrides, fn) => {
  const models = {
    StudentAdmission,
    Course,
    Payment,
    Expense,
    Attendance,
    Exam,
    ExamResult,
    HallTicket,
    Note,
    Assignment,
    LeaveRequest,
    SupportTicket,
    PracticeTest,
    PracticeAttempt,
    Certificate,
    LiveClass,
    User,
    Notification,
  };

  const originals = [];
  const recorded = [];

  for (const [name, model] of Object.entries(models)) {
    const modelOverrides = overrides[name] || {};
    for (const method of ["countDocuments", "aggregate", "find", "distinct"]) {
      if (typeof model[method] !== "function") continue;
      originals.push([model, method, model[method]]);
      model[method] = (...args) => {
        recorded.push({ model: name, method, args });
        if (typeof modelOverrides[method] === "function") {
          return modelOverrides[method](...args);
        }
        if (method === "countDocuments") return Promise.resolve(0);
        if (method === "aggregate") return Promise.resolve([]);
        if (method === "distinct") return Promise.resolve([]);
        return makeChain([]);
      };
    }
  }

  try {
    return await fn(recorded);
  } finally {
    for (const [model, method, original] of originals) {
      model[method] = original;
    }
  }
};

const makeRes = () => {
  const res = {
    statusCode: 200,
    body: null,
    status(code) {
      res.statusCode = code;
      return res;
    },
    json(payload) {
      res.body = payload;
      return res;
    },
  };
  return res;
};

test("dashboard overview rejects missing or invalid instituteId with 400", async () => {
  await assert.rejects(
    () => buildDashboardOverview({ instituteId: null }),
    (err) => err.statusCode === 400
  );

  await assert.rejects(
    () => buildDashboardOverview({ instituteId: "not-an-object-id" }),
    (err) => err.statusCode === 400
  );

  const req = { institute: {}, query: { instituteId: new mongoose.Types.ObjectId().toString() } };
  const res = makeRes();
  await getDashboardOverview(req, res, () => {});
  assert.equal(res.statusCode, 400);
  assert.equal(res.body.success, false);
});

test("dashboard overview returns clean empty structure with no sample values and enforces instituteId on every query", async () => {
  const trustedId = new mongoose.Types.ObjectId();
  const userId = new mongoose.Types.ObjectId();

  const data = await withStubbedModels({}, async (recorded) => {
    const result = await buildDashboardOverview({
      instituteId: trustedId,
      userId,
      now: new Date("2026-12-25T05:00:00.000Z"),
    });

    assert.ok(recorded.length >= 25, "Expected parallel overview queries to run");

    for (const call of recorded) {
      if (call.method === "aggregate") {
        const matchStage = call.args[0]?.[0]?.$match;
        assert.ok(matchStage, `${call.model}.aggregate must start with $match`);
        assert.equal(
          String(matchStage.instituteId),
          String(trustedId),
          `${call.model}.aggregate must filter by trusted instituteId`
        );
      } else if (call.method === "distinct") {
        assert.equal(
          String(call.args[1]?.instituteId),
          String(trustedId),
          `${call.model}.distinct must filter by trusted instituteId`
        );
      } else {
        assert.equal(
          String(call.args[0]?.instituteId),
          String(trustedId),
          `${call.model}.${call.method} must filter by trusted instituteId`
        );
      }
    }

    return result;
  });

  assert.equal(data.timezone, "Asia/Kolkata");
  assert.equal(data.notifications.unreadCount, 0);
  assert.equal(data.feeStatus.total, 0);
  assert.equal(data.feeStatus.fullyPaid, 0);
  assert.equal(data.feeStatus.partiallyPaid, 0);
  assert.equal(data.feeStatus.notPaid, 0);
  assert.deepEqual(data.expenseBreakdown, []);
  assert.equal(data.expenseTotal, 0);
  assert.deepEqual(data.studentsByCourse, []);
  assert.equal(data.attendance.total, 0);
  assert.equal(data.attendance.percent, 0);
  assert.equal(data.results.published, 0);
  assert.equal(data.results.draft, 0);
  assert.equal(data.results.awaitingPublication, 0);
  assert.equal(data.results.passPercent, 0);
  assert.deepEqual(data.topPerformers, []);
  assert.equal(data.practice.availableTests, 0);
  assert.equal(data.practice.completedAttempts, 0);
  assert.equal(data.helpDesk.total, 0);
  assert.deepEqual(data.recentTickets, []);
  assert.equal(data.leaveSummary.total, 0);
  assert.deepEqual(data.recentLeaves, []);
  assert.deepEqual(data.staffRoles, []);
  assert.deepEqual(data.todaysClasses, []);
  assert.deepEqual(data.examSchedule, []);
  assert.deepEqual(data.activity, []);
  assert.equal(data.attention.length, 6);
  for (const item of data.attention) {
    assert.equal(item.count, 0);
  }
});

test("dashboard overview controller ignores untrusted instituteId from query, body and headers", async () => {
  const trustedId = new mongoose.Types.ObjectId();
  const spoofedId = new mongoose.Types.ObjectId();

  await withStubbedModels({}, async (recorded) => {
    const req = {
      institute: { instituteId: trustedId },
      user: { _id: new mongoose.Types.ObjectId(), role: "admin" },
      query: { instituteId: spoofedId.toString() },
      body: { instituteId: spoofedId.toString() },
      headers: { "x-institute-id": spoofedId.toString() },
    };
    const res = makeRes();
    let forwardedError = null;

    await getDashboardOverview(req, res, (err) => { forwardedError = err; });

    assert.equal(forwardedError, null);
    assert.equal(res.statusCode, 200);
    assert.equal(res.body.success, true);

    for (const call of recorded) {
      const serialized = JSON.stringify(call.args);
      assert.equal(
        serialized.includes(spoofedId.toString()),
        false,
        `Spoofed instituteId leaked into ${call.model}.${call.method}`
      );
    }
  });
});

test("dashboard overview aggregates real populated records accurately without exposing sensitive fields", async () => {
  const trustedId = new mongoose.Types.ObjectId();
  const courseAId = new mongoose.Types.ObjectId();
  const courseBId = new mongoose.Types.ObjectId();
  const examId = new mongoose.Types.ObjectId();
  const now = new Date("2026-12-25T05:00:00.000Z"); // 10:30 AM IST on 2026-12-25

  const data = await withStubbedModels(
    {
      Notification: { countDocuments: () => Promise.resolve(3) },
      StudentAdmission: {
        aggregate: (pipeline) => {
          const isFeeStatus = pipeline.some((stage) => stage.$project?.bucket);
          if (isFeeStatus) {
            return Promise.resolve([
              { _id: "fullyPaid", count: 5 },
              { _id: "partiallyPaid", count: 2 },
              { _id: "notPaid", count: 1 },
            ]);
          }
          return Promise.resolve([
            { _id: courseAId, name: "Web Development", students: 6 },
          ]);
        },
        find: () =>
          makeChain([
            {
              _id: new mongoose.Types.ObjectId(),
              student_id: { firstName: "Aarav", surname: "Shah" },
              course_id: { courseTitle: "Web Development" },
              createdAt: new Date("2026-12-25T04:00:00.000Z"),
            },
          ]),
      },
      Course: {
        find: () =>
          makeChain([
            { _id: courseAId, courseTitle: "Web Development" },
            { _id: courseBId, courseTitle: "Data Science" },
          ]),
      },
      Expense: {
        aggregate: () =>
          Promise.resolve([
            { _id: "Salary", total: 50000 },
            { _id: "Rent", total: 15000 },
          ]),
      },
      Attendance: {
        aggregate: () =>
          Promise.resolve([
            { _id: "Present", count: 8 },
            { _id: "Absent", count: 1 },
            { _id: "Late", count: 1 },
          ]),
      },
      Exam: { countDocuments: () => Promise.resolve(4) },
      HallTicket: {
        aggregate: () =>
          Promise.resolve([
            {
              exam_id: examId,
              course_id: courseAId,
              courseTitle: "Web Development",
              examDate: new Date("2026-12-25T00:00:00.000Z"),
              startTime: "10:00",
              endTime: "12:00",
              scheduledStudents: 12,
            },
            {
              exam_id: new mongoose.Types.ObjectId(),
              course_id: courseBId,
              courseTitle: "Data Science",
              examDate: new Date("2026-12-26T00:00:00.000Z"),
              startTime: "14:00",
              endTime: "15:00",
              scheduledStudents: 9,
            },
          ]),
      },
      ExamResult: {
        aggregate: (pipeline) => {
          const groupId = pipeline.find((s) => s.$group)?._id;
          if (pipeline[0]?.$match?.attemptStatus === "InProgress") {
            return Promise.resolve([{ _id: examId, count: 7 }]);
          }
          if (pipeline[0]?.$match?.resultStatus === "Published") {
            return Promise.resolve([
              { _id: null, total: 10, passed: 8, avgPercentage: 76.44, avgMarks: 38.22 },
            ]);
          }
          assert.equal(typeof groupId === "undefined", true);
          return Promise.resolve([
            { _id: { resultStatus: "Published", attemptStatus: "Submitted" }, count: 10 },
            { _id: { resultStatus: "Draft", attemptStatus: "Submitted" }, count: 2 },
            { _id: { resultStatus: "Draft", attemptStatus: "InProgress" }, count: 1 },
          ]);
        },
        find: () =>
          makeChain([
            {
              _id: new mongoose.Types.ObjectId(),
              student_id: { firstName: "Diya", surname: "Patel" },
              course_id: { courseTitle: "Web Development" },
              percentage: 94.5,
              obtainedMarks: 47.25,
              totalMarks: 50,
              grade: "A+",
            },
          ]),
      },
      PracticeTest: { countDocuments: () => Promise.resolve(6) },
      PracticeAttempt: {
        aggregate: () => Promise.resolve([{ completedAttempts: 24, avgScore: 71.25 }]),
        countDocuments: () => Promise.resolve(11),
        distinct: () => Promise.resolve(["s1", "s2", "s3"]),
      },
      SupportTicket: {
        aggregate: () =>
          Promise.resolve([
            { _id: "Open", count: 2 },
            { _id: "In Progress", count: 1 },
            { _id: "Resolved", count: 5 },
          ]),
        find: () =>
          makeChain([
            {
              _id: new mongoose.Types.ObjectId(),
              ticketNumber: "TICKET-000007",
              title: "Receipt issue",
              priority: "High",
              status: "Open",
              category: "Fees & Payments",
              student_id: { firstName: "Karan", surname: "Verma", mobile: "9999999999" },
              createdAt: new Date("2026-12-25T03:00:00.000Z"),
            },
          ]),
      },
      LeaveRequest: {
        aggregate: () =>
          Promise.resolve([
            { _id: "Pending", count: 3 },
            { _id: "Approved", count: 4 },
          ]),
        find: () =>
          makeChain([
            {
              _id: new mongoose.Types.ObjectId(),
              student_id: { firstName: "Neha", surname: "Rao" },
              leave_type: "Sick Leave",
              from_date: new Date("2026-12-25T00:00:00.000Z"),
              to_date: new Date("2026-12-27T00:00:00.000Z"),
              status: "Pending",
              createdAt: new Date("2026-12-25T02:00:00.000Z"),
            },
          ]),
      },
      Note: {
        aggregate: () =>
          Promise.resolve([
            { _id: "Published", count: 9 },
            { _id: "Draft", count: 2 },
          ]),
        find: () =>
          makeChain([
            {
              _id: new mongoose.Types.ObjectId(),
              title: "React Hooks",
              publishedAt: new Date("2026-12-25T04:30:00.000Z"),
            },
          ]),
      },
      Assignment: {
        aggregate: () => Promise.resolve([{ _id: "Published", count: 5 }]),
        countDocuments: () => Promise.resolve(2),
        find: () => makeChain([]),
      },
      Certificate: {
        aggregate: () =>
          Promise.resolve([
            { _id: "Generated", count: 14 },
            { _id: "Shared", count: 6 },
            { _id: "Revoked", count: 1 },
          ]),
        countDocuments: () => Promise.resolve(4),
        find: () => makeChain([]),
      },
      Payment: {
        countDocuments: () => Promise.resolve(1),
        find: () =>
          makeChain([
            {
              _id: new mongoose.Types.ObjectId(),
              student_id: { firstName: "Diya", surname: "Patel" },
              amount: 12000,
              payment_date: new Date("2026-12-25T04:45:00.000Z"),
            },
          ]),
      },
      LiveClass: {
        find: () =>
          makeChain([
            {
              _id: new mongoose.Types.ObjectId(),
              title: "Live JS Session",
              course_id: { courseTitle: "Web Development" },
              batch_id: { batch_name: "Batch A" },
              facultyId: { name: "Prof. Rao" },
              scheduledStartAt: new Date("2026-12-25T04:30:00.000Z"),
              scheduledEndAt: new Date("2026-12-25T05:30:00.000Z"),
              status: "Live",
              meetingPlatform: "google_meet",
              meetingUrl: "https://secret.example.com/private",
            },
          ]),
      },
      User: {
        find: () =>
          makeChain([
            { _id: new mongoose.Types.ObjectId(), role: "admin", status: "active", password: "secret" },
            { _id: new mongoose.Types.ObjectId(), role: "staff", status: "active", assignedRole: { label: "Teacher", isActive: true } },
            { _id: new mongoose.Types.ObjectId(), role: "staff", status: "active", assignedRole: { label: "Teacher", isActive: true } },
            { _id: new mongoose.Types.ObjectId(), role: "staff", status: "suspended", assignedRole: { label: "Accountant", isActive: true } },
          ]),
      },
    },
    () =>
      buildDashboardOverview({
        instituteId: trustedId,
        userId: new mongoose.Types.ObjectId(),
        now,
      })
  );

  assert.equal(data.notifications.unreadCount, 3);
  assert.equal(data.feeStatus.total, 8);
  assert.equal(data.expenseTotal, 65000);
  assert.equal(data.studentsByCourse.length, 2);
  assert.equal(data.studentsByCourse[0].students, 6);
  assert.equal(data.studentsByCourse[1].students, 0);
  assert.equal(data.attendance.present, 8);
  assert.equal(data.attendance.percent, 80);
  assert.equal(data.examSchedule.length, 2);
  assert.equal(data.examSchedule[0].live, true);
  assert.equal(data.examSchedule[0].inProgressStudents, 7);
  assert.equal(data.examSchedule[1].live, false);
  assert.equal(data.results.published, 10);
  assert.equal(data.results.draft, 3);
  assert.equal(data.results.awaitingPublication, 2);
  assert.equal(data.results.passPercent, 80);
  assert.equal(data.results.averageMarks, 38.2);
  assert.equal(data.topPerformers[0].name, "Diya Patel");
  assert.equal(data.practice.availableTests, 6);
  assert.equal(data.practice.completedAttempts, 24);
  assert.equal(data.helpDesk.open, 2);
  assert.equal(data.recentTickets[0].mobile, undefined);
  assert.equal(data.recentLeaves[0].days, 3);
  assert.equal(data.staffSummary.active, 3);
  assert.equal(data.staffSummary.suspended, 1);
  assert.deepEqual(
    data.staffRoles.map(({ role, count }) => ({ role, count })),
    [
      { role: "Teacher", count: 2 },
      { role: "Admins", count: 1 },
    ]
  );
  assert.equal(data.todaysClasses[0].meetingUrl, undefined);
  assert.equal(data.activity[0].source, "payment");
  assert.equal(data.activity[1].source, "note");
  assert.equal(data.activity[2].source, "admission");
  assert.equal(
    data.attention.find((item) => item.id === "pending-fee-admissions").count,
    3
  );
  assert.equal(
    data.attention.find((item) => item.id === "draft-results").count,
    2
  );
});

test("dashboard router registers all 5 routes behind auth and admin role middleware", () => {
  const routes = dashboardRouter.stack
    .filter((layer) => layer.route)
    .map((layer) => layer.route.path);

  assert.deepEqual(routes.sort(), [
    "/fee-summary",
    "/overview",
    "/pending-actions",
    "/recent-admissions",
    "/summary",
  ]);

  const middlewareLayers = dashboardRouter.stack.filter((layer) => !layer.route);
  assert.ok(
    middlewareLayers.length >= 2,
    "Dashboard router must apply authenticate and authorizeRoles('admin') middleware"
  );
});
